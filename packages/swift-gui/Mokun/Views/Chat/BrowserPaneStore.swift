import AppKit
import Observation

/// What `ContentView` watches for an agent reveal: the chat on screen and its pane's counter.
struct BrowserRevealKey: Equatable {
    let sessionId: String?
    let seq: Int?
}

/// The browser companion: which chats have the pane open (in-app only, like
/// the Canvas) and the frame loop of the visible one. The runtime owns the
/// page; this store only shows its screencast and forwards the user's input.
///
/// Frame loop: while the pane is visible, one frame long poll
/// (`GET /api/browser-pane/frame`) is in flight at a time and the next starts
/// as soon as it answers, so frames show at the rate this client reads them.
/// Polling is what keeps the runtime's screencast running — hiding the pane
/// (or the view disappearing) just stops the loop, there is no hide message.
/// In the background the loop pauses 500 ms between reads (within the
/// runtime's watch grace); failures back off from 250 ms to 4 s. A frame older
/// than the last one means the pane's browser restarted: the size goes out
/// again. The decoded image lives in `frameImage`, read only by the leaf view
/// that draws it, so a frame never re-evaluates the pane's chrome.
///
/// Input: one `browserPaneInput` request in flight at a time, in order; what
/// piles up meanwhile collapses in `BrowserPaneInputQueue`. A copy / cut is
/// asked the same way, so it sees the page after everything typed before it;
/// the selection that comes back goes to the system pasteboard.
///
/// Element picker: while `isPicking`, the runtime highlights the element under
/// the pointer and a click picks it (`browserPanePick`). The runtime admits
/// the pick as an ordinary attachment; it goes to the composer reference
/// inbox (`references`, `ComposerReferenceInbox`) until that chat's composer
/// adopts it as a chip.
@MainActor
@Observable
final class BrowserPaneStore {
    nonisolated static let frameWaitMs = 1_000
    nonisolated static let backgroundPause: Duration = .milliseconds(500)
    nonisolated static let failurePause: Duration = .milliseconds(250)
    nonisolated static let maxFailurePause: Duration = .seconds(4)
    static let resizeDebounce: Duration = MokunTiming.layoutDebounce

    private var openSessions: Set<String> = []
    /// Chats whose pane fills the detail (full screen, like the Canvas).
    private var expandedSessions: Set<String> = []
    /// Latest frame of the visible chat's page, already decoded — read only by
    /// `BrowserFrameImage`, so a new frame redraws the image and nothing else.
    private(set) var frameImage: CGImage?
    /// The visible chat's page has a frame to draw (changes once, not per frame).
    private(set) var hasFrame = false
    private(set) var frameSize: CGSize = .zero
    private(set) var frameSessionId: String?
    /// The pane state that came with the last frame read (fresher than the
    /// throttled wire scalar while the page is busy).
    private(set) var polledState: BrowserPaneState?
    /// The runtime's reason for the last failed navigation / input.
    var lastError: String?
    /// The visible chat's page is in element-picking mode.
    private(set) var isPicking = false
    /// Page prompts this client answered (hidden before the wire state catches up).
    private(set) var answeredPromptIds: Set<String> = []
    /// Saved workflows of the visible chat (the pane's Workflows menu).
    private(set) var workflows: [BrowserWorkflowSummary] = []
    /// Name of this client's running recording, or nil.
    private(set) var recordingName: String?
    /// The visible frame belongs to the visible chat (a chat switch keeps the
    /// old frame on screen, inert, until the first new one arrives).
    private(set) var frameIsLive = false
    /// The next drag over the page marks an area for the composer.
    private(set) var isMarkingArea = false
    /// False while a resize is unanswered: pointer input would map through the old layout.
    private(set) var pointerInputReady = true
    let tools = BrowserPageToolsStore()
    /// The start page of the pane without a page, and the server badge's source.
    let launchpad = BrowserLaunchpadStore()
    /// The DevTools drawer's console and network log.
    let devtools = BrowserDevtoolsStore()
    /// Restart of the dev server a load error belongs to.
    let taskRestart = BrowserTaskRestartStore()

    @ObservationIgnored weak var client: BrowserPaneClient? {
        didSet {
            cookieImport.client = client as? BrowserCookieImportClient
            tools.client = client as? BrowserPageToolsClient
            launchpad.client = client as? BrowserLaunchpadClient
            devtools.client = client as? BrowserDevtoolsClient
            taskRestart.client = client as? BrowserChatLinkClient
            taskRestart.launchpadClient = client as? BrowserLaunchpadClient
            tools.report = { [weak self] in self?.lastError = $0 }
        }
    }
    /// Saved-workflow menu calls (`browserPaneWorkflows` / run / record).
    @ObservationIgnored weak var workflowClient: BrowserPaneWorkflowClient?
    /// Where admitted picks wait for their chat's composer.
    @ObservationIgnored weak var references: ComposerReferenceSink?
    /// Sign-ins from the user's own browsers (offer + menu).
    let cookieImport = BrowserCookieImportStore()
    @ObservationIgnored private var visibleSessionId: String?
    /// The chat the pane wants to show, whether or not the window can be seen.
    @ObservationIgnored private var wantedSessionId: String?
    @ObservationIgnored private var windowWatching = true
    /// The size of the resize in flight and the frame count since it was answered.
    @ObservationIgnored private var requestedSize: (width: Int, height: Int)?
    @ObservationIgnored private var framesSinceResizeAck: Int?
    @ObservationIgnored private var lastSeq: Int?
    @ObservationIgnored private var pollFailures = 0
    @ObservationIgnored private var pollTask: Task<Void, Never>?
    @ObservationIgnored private var inputs = BrowserPaneInputQueue()
    /// Where a copy / cut puts the page's selection (tests substitute a recorder).
    @ObservationIgnored var writeClipboard: (String) -> Void = BrowserPaneClipboard.write
    @ObservationIgnored private var inputPump: Task<Void, Never>?
    @ObservationIgnored private var inputPumpGeneration = 0
    @ObservationIgnored private var resizeTask: Task<Void, Never>?
    @ObservationIgnored private var lastSentSize: (width: Int, height: Int, scale: Double)?
    /// Last page-area size seen, re-sent whenever the pane becomes visible.
    @ObservationIgnored private var knownSize: (size: CGSize, backingScale: CGFloat)?
    /// While a start / cancel is unanswered, the polled state may predate it.
    @ObservationIgnored private var pickRequestInFlight = false
    /// Last `revealSeq` seen per chat.
    @ObservationIgnored private var revealSeen: [String: Int] = [:]

    // MARK: Open / close (client-local: the user, or an agent page reveal — S4 exception)

    func isOpen(for sessionId: String?) -> Bool {
        guard let sessionId, !sessionId.isEmpty else { return false }
        return openSessions.contains(sessionId)
    }

    /// The pane is asked for, open already or not: what covers it makes way.
    @ObservationIgnored var onOpen: ((String) -> Void)?

    func open(sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        openSessions.insert(sessionId)
        onOpen?(sessionId)
    }

    func close(sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        openSessions.remove(sessionId)
        expandedSessions.remove(sessionId)
    }

    func isExpanded(for sessionId: String?) -> Bool {
        guard let sessionId, !sessionId.isEmpty else { return false }
        return expandedSessions.contains(sessionId)
    }

    func setExpanded(_ expanded: Bool, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty, !expanded || openSessions.contains(sessionId) else { return }
        if expanded { expandedSessions.insert(sessionId) } else { expandedSessions.remove(sessionId) }
    }

    func toggleExpanded(sessionId: String?) {
        setExpanded(!isExpanded(for: sessionId), sessionId: sessionId)
    }

    /// The agent opened a page while the pane was hidden (`revealSeq` rose): open the
    /// pane for that chat. A chat's first number is the one its pane was launched with,
    /// so it only counts as a reveal while a turn is running; seen when merely switching
    /// to a chat, it is a stale one that must not reopen a pane the user closed. Nothing
    /// is recorded until the chat has a pane (`seq == nil`).
    func observeReveal(_ seq: Int?, sessionId: String?, agentRunning: Bool = false) {
        guard let sessionId, !sessionId.isEmpty, let seq else { return }
        let previous = revealSeen[sessionId]
        revealSeen[sessionId] = max(seq, previous ?? 0)
        if seq > (previous ?? 0), previous != nil || agentRunning { open(sessionId: sessionId) }
    }

    // MARK: Visibility + frame loop

    /// Call with the displayed chat whenever the pane's visibility changes.
    func setVisible(_ visible: Bool, sessionId: String?) {
        wantedSessionId = visible ? sessionId : nil
        applyVisibility()
    }

    /// The window is occluded, minimized or the app hidden: nothing shows the
    /// page, so the poll stops and the runtime's idle close can run.
    func setWindowWatching(_ watching: Bool) {
        guard watching != windowWatching else { return }
        windowWatching = watching
        applyVisibility()
    }

    private func applyVisibility() {
        let target = windowWatching ? wantedSessionId : nil
        guard target != visibleSessionId else { return }
        if visibleSessionId != nil { stopLoop() }
        visibleSessionId = target
        guard let target else { return }
        if frameSessionId != target {
            frameIsLive = false
            polledState = nil
            isPicking = false
            isMarkingArea = false
            tools.reset()
            launchpad.reset()
            taskRestart.reset()
            devtools.reset()
            workflows = []
            if recordingName != nil { recordingName = nil }
            frameSessionId = target
        }
        lastSeq = nil
        lastSentSize = nil
        pollFailures = 0
        requestedSize = nil
        framesSinceResizeAck = nil
        pointerInputReady = true
        startLoop(sessionId: target)
        refreshWorkflows(sessionId: target)
        if let knownSize { resize(to: knownSize.size, backingScale: knownSize.backingScale) }
    }

    private func startLoop(sessionId: String) {
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                let read = await self.pollOnce(sessionId: sessionId)
                self.pollFailures = read ? 0 : self.pollFailures + 1
                if let pause = Self.pause(afterRead: read, appActive: NSApp.isActive, failures: self.pollFailures) {
                    try? await Task.sleep(for: pause)
                }
            }
        }
    }

    private func stopLoop() {
        pollTask?.cancel()
        pollTask = nil
        resizeTask?.cancel()
        resizeTask = nil
        inputPump?.cancel()
        inputPump = nil
        inputs.removeAll()
    }

    /// Whether the read answered at all (false = transport / runtime failure).
    private func pollOnce(sessionId: String) async -> Bool {
        guard let client, visibleSessionId == sessionId else { return false }
        guard let read = await client.readBrowserPaneFrame(
            afterSeq: lastSeq, waitMs: Self.frameWaitMs, sessionId: sessionId
        ) else { return false }
        guard !Task.isCancelled, visibleSessionId == sessionId else { return true }
        if let state = read.state {
            if !state.equalsIgnoringActionAge(polledState) { polledState = state }
        } else if polledState != nil {
            polledState = nil
        }
        if let promptId = read.state?.prompt?.id {
            if answeredPromptIds.contains(where: { $0 != promptId }) {
                answeredPromptIds = answeredPromptIds.filter { $0 == promptId }
            }
        } else if !answeredPromptIds.isEmpty {
            answeredPromptIds = []
        }
        let picking = read.state?.picking == true
        if !pickRequestInFlight, isPicking != picking { isPicking = picking }
        if read.state == nil {
            clearFrame()
            tools.reset()
            devtools.reset()
            return true
        }
        guard let frame = read.frame else { return true }
        // A frame older than the last one: the runtime's browser restarted
        // (new sequence) and runs at its default size until told again.
        if let lastSeq, frame.seq < lastSeq {
            lastSentSize = nil
            if let knownSize { resize(to: knownSize.size, backingScale: knownSize.backingScale) }
        }
        // Past this frame even when it does not decode — re-asking for it would spin.
        lastSeq = frame.seq
        guard let image = read.image else { return true }
        frameImage = image
        if !hasFrame { hasFrame = true }
        if !frameIsLive { frameIsLive = true }
        let size = CGSize(width: frame.width, height: frame.height)
        if frameSize != size { frameSize = size }
        updatePointerReadiness(frameSize: size, emulating: read.state?.emulation != nil)
        return true
    }

    /// A resize leaves pointer input waiting until a frame has the new layout —
    /// by size, or (when the runtime clamps or emulates) two frames after the answer.
    private func updatePointerReadiness(frameSize: CGSize, emulating: Bool) {
        if let count = framesSinceResizeAck { framesSinceResizeAck = count + 1 }
        let settled = (framesSinceResizeAck ?? 0) >= 2
        let ready = settled || BrowserPaneGeometry.acceptsPointer(
            requested: requestedSize, frame: frameSize, emulating: emulating)
        if ready { requestedSize = nil; framesSinceResizeAck = nil }
        if pointerInputReady != ready { pointerInputReady = ready }
    }

    private func clearFrame() {
        frameIsLive = false
        frameImage = nil
        if hasFrame { hasFrame = false }
        if frameSize != .zero { frameSize = .zero }
    }

    /// The long poll paces itself; pause only after failures — doubling per
    /// failure in a row, no hot loop against a broken runtime — or while the
    /// app is in the background.
    nonisolated static func pause(afterRead answered: Bool, appActive: Bool, failures: Int = 1) -> Duration? {
        if !answered {
            let doubled = failurePause * (1 << min(max(failures - 1, 0), 8))
            return min(doubled, maxFailurePause)
        }
        return appActive ? nil : backgroundPause
    }

    /// Debounced `browserPaneResize` with the page area's size in points (= CSS px).
    func resize(to size: CGSize, backingScale: CGFloat) {
        if size.width >= 40, size.height >= 40 { knownSize = (size, backingScale) }
        guard let sessionId = visibleSessionId, size.width >= 40, size.height >= 40 else { return }
        let width = Int(size.width.rounded())
        let height = Int(size.height.rounded())
        let scale = BrowserPaneGeometry.deviceScaleFactor(backingScale: backingScale)
        if let last = lastSentSize, last.width == width, last.height == height, last.scale == scale { return }
        resizeTask?.cancel()
        if frameImage != nil {
            requestedSize = (width, height)
            framesSinceResizeAck = nil
            let matches = Int(frameSize.width.rounded()) == width && Int(frameSize.height.rounded()) == height
            if pointerInputReady != matches { pointerInputReady = matches }
        }
        resizeTask = Task { [weak self] in
            try? await Task.sleep(for: Self.resizeDebounce)
            guard let self, !Task.isCancelled, self.visibleSessionId == sessionId else { return }
            self.lastSentSize = (width, height, scale)
            let sent = await self.client?.browserPaneResize(
                width: width, height: height, deviceScaleFactor: scale, sessionId: sessionId) ?? false
            if sent { self.framesSinceResizeAck = 0 } else { self.requestedSize = nil; self.pointerInputReady = true }
            // Lost: the next resize or poll sends it again.
            if !sent, let last = self.lastSentSize, last.width == width, last.height == height {
                self.lastSentSize = nil
            }
        }
    }

    // MARK: User actions

    func navigate(url: String? = nil, action: String? = nil, tabId: String? = nil, sessionId: String?) {
        lastError = nil
        Task { [weak self, client] in
            guard let result = await client?.browserPaneNavigate(
                url: url, action: action, tabId: tabId, sessionId: sessionId
            ) else { return }
            if !result.success { self?.lastError = result.reason ?? String(localized: "The page could not be opened.") }
        }
    }

    func send(_ input: BrowserPaneUserInput) {
        guard let sessionId = visibleSessionId, frameIsLive || !hasFrame || !input.isPointerAction else { return }
        if input.isPointerAction, !pointerInputReady { return }
        if isPicking, case .click(let x, let y, "left", _, _) = input {
            pickElement(x: x, y: y, sessionId: sessionId)
            return
        }
        inputs.enqueue(input)
        guard inputPump == nil else { return }
        inputPumpGeneration += 1
        let generation = inputPumpGeneration
        inputPump = Task { [weak self] in
            await self?.drainInputs(sessionId: sessionId)
            guard let self, self.inputPumpGeneration == generation else { return }
            self.inputPump = nil
        }
    }

    private func drainInputs(sessionId: String) async {
        while !Task.isCancelled, visibleSessionId == sessionId, let next = inputs.next() {
            guard let result = await client?.browserPaneInput(next, sessionId: sessionId) else { return }
            if !result.success, let reason = result.reason { lastError = reason }
            else if next.answersWithSelection, let text = result.text, !text.isEmpty { writeClipboard(text) }
        }
    }

    // MARK: Element picker

    func setPicking(_ picking: Bool, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        lastError = nil
        isPicking = picking
        pickRequestInFlight = true
        Task { [weak self, client] in
            let result = await client?.browserPaneSetPicking(picking, sessionId: sessionId)
            guard let self else { return }
            self.pickRequestInFlight = false
            if result?.success != true {
                self.isPicking = false
                if picking { self.lastError = result?.reason ?? String(localized: "Element selection is not available.") }
            }
        }
    }

    private func pickElement(x: Double, y: Double, sessionId: String) {
        isPicking = false
        pickRequestInFlight = true
        admitReference(x: x, y: y, sessionId: sessionId)
    }

    func setMarkingArea(_ marking: Bool, sessionId: String?) {
        if marking, isPicking { setPicking(false, sessionId: sessionId) }
        isMarkingArea = marking
    }

    /// A marked rectangle (viewport CSS px): the reference chip and the cropped
    /// image land in the composer like an element pick.
    func pickArea(_ rect: CGRect, sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        isMarkingArea = false
        Task { [weak self, client] in
            let outcomes = await (client as? BrowserPageToolsClient)?
                .browserPanePickRegion(rect, sessionId: sessionId) ?? []
            for outcome in outcomes { self?.adoptReference(outcome, sessionId: sessionId) }
            if outcomes.isEmpty { self?.lastError = String(localized: "The runtime is not connected.") }
        }
    }

    private func admitReference(x: Double, y: Double, sessionId: String) {
        Task { [weak self, client] in
            let outcome = await client?.browserPanePickElement(x: x, y: y, sessionId: sessionId)
            self?.adoptReference(outcome, sessionId: sessionId)
        }
    }

    func adoptReference(_ outcome: AttachActionOutcome?, sessionId: String) {
        pickRequestInFlight = false
        switch outcome ?? .rejected(code: nil, reason: String(localized: "The runtime is not connected.")) {
        case .attached(let attachment):
            references?.deliverReference(attachment, sessionId: sessionId)
            // The composer must be on screen to show the chip.
            setExpanded(false, sessionId: sessionId)
        case .rejected(_, let reason):
            lastError = reason
        }
    }

    // MARK: Page prompts (dialogs, passkeys, dropdowns, file choosers)

    /// The prompt to show, unless this client already answered it (the wire
    /// state may still carry it for a moment).
    func visiblePrompt(_ prompt: BrowserPanePrompt?) -> BrowserPanePrompt? {
        guard let prompt, !answeredPromptIds.contains(prompt.id) else { return nil }
        return prompt
    }

    /// The user's answer to the page prompt the pane shows.
    func answerPrompt(
        _ prompt: BrowserPanePrompt,
        accept: Bool,
        value: String? = nil,
        index: Int? = nil,
        files: [String]? = nil,
        credentials: (username: String, password: String)? = nil,
        sessionId: String?
    ) {
        answeredPromptIds.insert(prompt.id)
        lastError = nil
        let id = prompt.id
        Task { [weak self, client] in
            let result: WorkbenchActionResult
            if let credentials, let tools = client as? BrowserPageToolsClient {
                result = await tools.browserPaneAnswerAuth(
                    id: id, accept: accept, username: credentials.username,
                    password: credentials.password, sessionId: sessionId)
            } else if let promptClient = client as? BrowserPanePromptClient {
                result = await promptClient.browserPaneAnswerPrompt(
                    id: id, accept: accept, value: value, index: index, files: files, sessionId: sessionId)
            } else {
                result = WorkbenchActionResult(success: false, reason: nil)
            }
            guard !result.success else { return }
            // The page still waits under its dialog: show the prompt again.
            self?.answeredPromptIds.remove(id)
            self?.lastError = result.reason ?? String(localized: "The page did not take the answer.")
        }
    }

    // MARK: Workflows (record / replay)

    /// Load the visible chat's saved workflows for the pane's menu.
    func refreshWorkflows(sessionId: String?) {
        guard let sessionId, !sessionId.isEmpty else { return }
        Task { [weak self, workflowClient] in
            let list = await workflowClient?.browserPaneListWorkflows(sessionId: sessionId) ?? []
            guard let self, self.visibleSessionId == sessionId else { return }
            self.workflows = list
        }
    }

    func runWorkflow(_ name: String, sessionId: String?) {
        lastError = nil
        Task { [weak self, workflowClient] in
            let result = await workflowClient?.browserPaneRunWorkflow(name: name, sessionId: sessionId)
            if result?.success != true {
                self?.lastError = result?.reason ?? String(localized: "The flow could not run.")
            }
        }
    }

    func startRecording(name: String, sessionId: String?) {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        lastError = nil
        Task { [weak self, workflowClient] in
            guard let result = await workflowClient?.browserPaneRecord(
                action: "start", name: trimmed, sessionId: sessionId
            ) else { return }
            if result.success { self?.recordingName = trimmed } else { self?.lastError = result.reason }
        }
    }

    func stopRecording(sessionId: String?) {
        lastError = nil
        Task { [weak self, workflowClient] in
            guard let result = await workflowClient?.browserPaneRecord(
                action: "stop", name: nil, sessionId: sessionId
            ) else { return }
            guard let self else { return }
            if result.success {
                self.recordingName = nil
                self.refreshWorkflows(sessionId: sessionId)
            } else {
                self.lastError = result.reason
            }
        }
    }

    func cancelPendingWork() {
        tools.cancelPendingWork()
        devtools.cancelPendingWork()
        setVisible(false, sessionId: nil)
        stopLoop()
    }
}
