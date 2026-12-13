import MokunGUIKit
import CoreGraphics
import Foundation

/// What the pane needs from the runtime; `CompanionAPI` conforms, tests substitute a recorder.
@MainActor
protocol BrowserPaneTransport: AnyObject {
    func readBrowserFrame(sessionId: String, afterSeq: Int?, waitMs: Int) async -> BrowserPaneFrameRead?
    func browserPaneAction(_ method: String, params: [String: Any], sessionId: String) async -> BrowserPaneActionResult
    func browserPaneDiagnostics(params: [String: Any], sessionId: String) async -> BrowserPaneDiagnostics.Reading
}

extension BrowserPaneTransport {
    func browserPaneDiagnostics(params: [String: Any], sessionId: String) async -> BrowserPaneDiagnostics.Reading { .failed }
}

struct BrowserPaneActionResult: Equatable, Sendable {
    let success: Bool
    let reason: String?
    /// After a click: whether the page's focus now takes typed text (nil when the runtime did not say).
    var editable: Bool? = nil

    static func parse(_ data: Data) -> BrowserPaneActionResult {
        struct Failure: Decodable { let message: String? }
        struct Result: Decodable { let success: Bool?; let reason: String?; let error: String?; let editable: Bool? }
        struct Reply: Decodable { let result: Result?; let error: Failure? }
        guard let reply = try? JSONDecoder().decode(Reply.self, from: data) else {
            return BrowserPaneActionResult(success: false, reason: nil)
        }
        if let message = reply.error?.message { return BrowserPaneActionResult(success: false, reason: message) }
        return BrowserPaneActionResult(
            success: reply.result?.success == true, reason: reply.result?.reason ?? reply.result?.error,
            editable: reply.result?.editable)
    }
}

/// Where a tap left the page's focus: the view raises the keyboard for a field and drops it elsewhere.
/// `seq` rises on every report, so a tap into another field is a change even when both take text.
struct BrowserPageFocus: Equatable {
    let seq: Int
    let takesText: Bool
}

/// The phone's view of a chat's browser pane. The runtime owns the page; this
/// store reads its screencast and forwards touches.
///
/// Frame loop: one long poll (`GET /api/browser-pane/frame`) in flight, the
/// next as soon as it answers, `afterSeq` acknowledging the last frame read.
/// Polling is what keeps the runtime's screencast running, so `stop()` is all
/// it takes to let the pane go idle. The phone's page area replaces the
/// pane's viewport while watched; `stop()` puts the viewport seen at the start back.
@MainActor
final class BrowserPaneStore: ObservableObject {
    nonisolated static let frameWaitMs = 1_000
    static let resizeDebounce: Duration = .milliseconds(150)

    @Published private(set) var state: BrowserPaneState?
    @Published private(set) var frameImage: CGImage?
    @Published private(set) var frameSize: CGSize = .zero
    /// The first read answered: until then "no page" would be a guess.
    @Published private(set) var hasAnswer = false
    /// The runtime's reason for the last failed navigation / input / answer.
    @Published var notice: String?
    @Published private(set) var answeredPromptIds: Set<String> = []
    /// Console errors and failed requests of the active tab; nil while there are none to show.
    @Published private(set) var diagnostics: BrowserPaneDiagnostics?
    /// Where the last tap left the page's focus; nil until a tap reported it.
    @Published private(set) var pageFocus: BrowserPageFocus?

    private weak var transport: BrowserPaneTransport?
    private var sessionId: String?
    private var lastSeq: Int?
    private var loop: Task<Void, Never>?
    private var inputs = BrowserPageInputQueue()
    private var pump: Task<Void, Never>?
    private var resizeTask: Task<Void, Never>?
    private var lastSentSize: (width: Int, height: Int)?
    private var areaSize: CGSize?
    private var areaScale: Double = 2
    /// The pane's own viewport before the first resize from here.
    private var originalViewport: BrowserPaneState.Viewport?
    /// A restore the runtime has not acknowledged: until it has, the pane may still show the phone's size,
    /// so a restart of the same chat takes this as the original instead of reading the phone's size.
    private var pendingRestore: (sessionId: String, viewport: BrowserPaneState.Viewport)?
    private var dismissedPromptIds: Set<String> = []
    /// Active tab and log revision the diagnostics were last asked for.
    private var diagnosticsKey: String?
    private var diagnosticsCursor: String?
    private var diagnosticsTask: Task<Void, Never>?

    init(transport: BrowserPaneTransport?) {
        self.transport = transport
    }

    func attach(_ transport: BrowserPaneTransport) {
        self.transport = transport
    }

    // MARK: Frame loop

    func start(sessionId: String) {
        guard loop == nil || self.sessionId != sessionId else { return }
        stop()
        self.sessionId = sessionId
        lastSeq = nil
        lastSentSize = nil
        hasAnswer = false
        resetDiagnostics()
        loop = Task { [weak self] in
            var failures = 0
            while !Task.isCancelled {
                guard let self else { return }
                let answered = await self.pollOnce(sessionId: sessionId)
                failures = answered ? 0 : failures + 1
                if let pause = BrowserFramePacing.pause(afterRead: answered, appActive: true, failures: failures) {
                    try? await Task.sleep(for: pause)
                }
            }
        }
        sendResizeIfNeeded()
    }

    func stop() {
        loop?.cancel()
        loop = nil
        resizeTask?.cancel()
        resizeTask = nil
        pump?.cancel()
        pump = nil
        resetDiagnostics()
        inputs.removeAll()
        restoreViewport()
        sessionId = nil
    }

    private func pollOnce(sessionId: String) async -> Bool {
        guard let transport,
              let read = await transport.readBrowserFrame(
                sessionId: sessionId, afterSeq: lastSeq, waitMs: Self.frameWaitMs)
        else { return false }
        guard !Task.isCancelled, self.sessionId == sessionId else { return true }
        hasAnswer = true
        if state != read.state { state = read.state }
        refreshDiagnostics(read.state, sessionId: sessionId)
        let promptId = read.state?.prompt?.id
        answeredPromptIds = answeredPromptIds.filter { $0 == promptId }
        dismissedPromptIds = dismissedPromptIds.filter { $0 == promptId }
        guard read.state != nil else {
            frameImage = nil
            frameSize = .zero
            return true
        }
        if originalViewport == nil {
            originalViewport = Self.originalViewport(
                pending: pendingRestore, sessionId: sessionId, observed: read.state?.viewport)
        }
        guard let frame = read.frame else { return true }
        // An older sequence: the runtime's browser restarted at its default size.
        if let lastSeq, frame.seq < lastSeq {
            lastSentSize = nil
            sendResizeIfNeeded()
        }
        lastSeq = frame.seq
        if let image = read.image {
            frameImage = image
            frameSize = CGSize(width: frame.width, height: frame.height)
        }
        return true
    }

    // MARK: Diagnostics

    private func resetDiagnostics() {
        diagnosticsTask?.cancel()
        diagnosticsTask = nil
        diagnosticsKey = nil
        diagnosticsCursor = nil
        diagnostics = nil
    }

    /// Asks for the counts when the active tab or its log revision moved, never per frame.
    private func refreshDiagnostics(_ state: BrowserPaneState?, sessionId: String) {
        guard let tabId = state?.activeTabId, let revision = state?.logRevision else {
            if diagnosticsKey != nil { resetDiagnostics() }
            return
        }
        let key = "\(tabId)#\(revision)"
        guard key != diagnosticsKey, let transport else { return }
        diagnosticsKey = key
        diagnosticsTask?.cancel()
        var params: [String: Any] = ["tabId": tabId, "limit": 1]
        if let diagnosticsCursor { params["cursor"] = diagnosticsCursor }
        diagnosticsTask = Task { [weak self] in
            let reading = await transport.browserPaneDiagnostics(params: params, sessionId: sessionId)
            guard let self, !Task.isCancelled, self.sessionId == sessionId, self.diagnosticsKey == key else { return }
            switch reading {
            case .unchanged: break
            case .counts(let counts, let cursor):
                self.diagnostics = counts.isEmpty ? nil : counts
                self.diagnosticsCursor = cursor
            case .failed: break
            }
        }
    }

    // MARK: Viewport

    func resize(to size: CGSize, screenScale: CGFloat) {
        areaSize = size
        areaScale = BrowserViewportMapping.deviceScaleFactor(screenScale: screenScale)
        sendResizeIfNeeded()
    }

    private func sendResizeIfNeeded() {
        guard sessionId != nil, let areaSize, let target = BrowserViewportMapping.resizeTarget(for: areaSize),
              lastSentSize?.width != target.width || lastSentSize?.height != target.height
        else { return }
        resizeTask?.cancel()
        let sessionId = sessionId
        resizeTask = Task { [weak self] in
            try? await Task.sleep(for: Self.resizeDebounce)
            guard let self, !Task.isCancelled, let sessionId, self.sessionId == sessionId else { return }
            self.lastSentSize = target
            let result = await self.transport?.browserPaneAction(
                "browserPaneResize",
                params: ["width": target.width, "height": target.height, "deviceScaleFactor": self.areaScale],
                sessionId: sessionId)
            if result?.success != true, self.lastSentSize?.width == target.width { self.lastSentSize = nil }
        }
    }

    /// The viewport to put back: an unacknowledged restore of this chat wins over what the pane shows now.
    static func originalViewport(
        pending: (sessionId: String, viewport: BrowserPaneState.Viewport)?, sessionId: String,
        observed: BrowserPaneState.Viewport?
    ) -> BrowserPaneState.Viewport? {
        if let pending, pending.sessionId == sessionId { return pending.viewport }
        return observed
    }

    private func restoreViewport() {
        guard lastSentSize != nil, let original = originalViewport, let transport, let sessionId else { return }
        lastSentSize = nil
        originalViewport = nil
        pendingRestore = (sessionId, original)
        Task { [weak self] in
            let result = await transport.browserPaneAction(
                "browserPaneResize", params: ["width": original.width, "height": original.height], sessionId: sessionId)
            guard result.success, let self, self.pendingRestore?.sessionId == sessionId,
                  self.pendingRestore?.viewport == original else { return }
            self.pendingRestore = nil
        }
    }

    // MARK: Actions

    /// Sends the typed text as written: the runtime resolves a user's address (scheme, local http, search phrase,
    /// the chosen search engine) the same way for every client.
    func navigate(to address: String) {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        navigation(["url": trimmed])
    }

    func open(_ request: BrowserPaneRequest) {
        if let params = request.navigation { navigation(params) }
    }

    func navigate(action: String) {
        navigation(["action": action])
    }

    private func navigation(_ params: [String: Any]) {
        guard let transport, let sessionId else { return }
        notice = nil
        Task { [weak self] in
            let result = await transport.browserPaneAction("browserPaneNavigate", params: params, sessionId: sessionId)
            if !result.success { self?.notice = result.reason ?? String(localized: "The page could not be opened.") }
        }
    }

    /// Hands the page to the user (`take`) or back to the agent (`release`).
    func drive(_ action: String) {
        guard let transport, let sessionId else { return }
        Task { [weak self] in
            let result = await transport.browserPaneAction("browserPaneDrive", params: ["action": action], sessionId: sessionId)
            if !result.success, let reason = result.reason { self?.notice = reason }
        }
    }

    func send(_ input: BrowserPageInput) {
        guard sessionId != nil else { return }
        inputs.enqueue(input)
        guard pump == nil else { return }
        pump = Task { [weak self] in
            await self?.drainInputs()
            self?.pump = nil
        }
    }

    private func drainInputs() async {
        while !Task.isCancelled, let sessionId, let transport, let next = inputs.next() {
            let result = await transport.browserPaneAction(
                "browserPaneInput", params: ["event": next.payload], sessionId: sessionId)
            if !result.success, let reason = result.reason { notice = reason }
            if case .click = next, let editable = result.editable {
                pageFocus = BrowserPageFocus(seq: (pageFocus?.seq ?? 0) + 1, takesText: editable)
            }
        }
    }

    // MARK: Page prompts

    var visiblePrompt: BrowserPaneState.Prompt? {
        guard let prompt = state?.prompt, !answeredPromptIds.contains(prompt.id),
              !dismissedPromptIds.contains(prompt.id) else { return nil }
        return prompt
    }

    /// Hides a prompt only the Mac can answer, for as long as it stays open.
    func dismissLocally(_ prompt: BrowserPaneState.Prompt) {
        dismissedPromptIds.insert(prompt.id)
    }

    /// Answers `prompt`; a refusal brings it back. Credentials are passed
    /// through and kept nowhere.
    func answer(
        _ prompt: BrowserPaneState.Prompt, accept: Bool, value: String? = nil, index: Int? = nil,
        username: String? = nil, password: String? = nil
    ) {
        guard let transport, let sessionId else { return }
        answeredPromptIds.insert(prompt.id)
        notice = nil
        var params: [String: Any] = ["id": prompt.id, "accept": accept]
        if let value { params["value"] = value }
        if let index { params["index"] = index }
        if let username { params["username"] = username }
        if let password { params["password"] = password }
        Task { [weak self] in
            let result = await transport.browserPaneAction("browserPanePrompt", params: params, sessionId: sessionId)
            guard let self, !result.success else { return }
            self.answeredPromptIds.remove(prompt.id)
            self.notice = result.reason ?? String(localized: "The page did not take the answer.")
        }
    }
}

extension CompanionAPI: BrowserPaneTransport {
    func readBrowserFrame(sessionId: String, afterSeq: Int?, waitMs: Int) async -> BrowserPaneFrameRead? {
        guard let body = await browserFrameBody(sessionId: sessionId, afterSeq: afterSeq, waitMs: waitMs) else {
            return nil
        }
        return await Task.detached { BrowserPaneFrameRead.decode(body: body) }.value
    }

    func browserPaneAction(_ method: String, params: [String: Any], sessionId: String) async -> BrowserPaneActionResult {
        guard let reply = await rawAction(method, params: params, sessionId: sessionId) else {
            return BrowserPaneActionResult(success: false, reason: String(localized: "The runtime is not connected."))
        }
        return BrowserPaneActionResult.parse(reply.data)
    }

    func browserPaneDiagnostics(params: [String: Any], sessionId: String) async -> BrowserPaneDiagnostics.Reading {
        guard let reply = await rawAction("browserPaneDevtools", params: params, sessionId: sessionId) else { return .failed }
        return BrowserPaneDiagnostics.parse(reply.data)
    }
}
