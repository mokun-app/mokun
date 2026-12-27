import MokunGUIKit
import Foundation
import Network
import os
import UIKit

/// HTTPS + secure WebSocket client for one companion host. Mirrors the Mac
/// `MokunAPIService` subset: `X-Mokun-Token` (this phone's device token) on
/// HTTP and on the WS upgrade, the Mac's certificate pinned on every
/// connection, full `state` snapshot on connect, `statePatch` merges afterwards.
@MainActor
final class CompanionAPI: ObservableObject {

    enum ConnectionStatus: Equatable {
        case idle
        case connecting
        case connected
        case failed(String)
    }

    @Published var status: ConnectionStatus = .idle
    /// Set while the backoff waits after a failed attempt, so the connecting screen can say why.
    @Published private(set) var isRetrying = false
    /// Mac or PC, from the runtime's /health on every connect (the saved host's kind until it answers).
    @Published private(set) var hostKind: HostKind = .mac
    /// Told the kind a host answered with, so the saved host keeps it.
    var onHostKind: ((UUID, HostKind) -> Void)?
    /// Told the origins a host listed in its /health, so the saved host keeps them.
    var onHostEndpoints: ((UUID, [String]) -> Void)?
    /// The origin the last connect settled on; the next one tries it first. A code surface is handed its
    /// parent's, so it does not race again from the paired address.
    var preferredOrigin: String?
    /// Origins the Mac itself listed; they replace the saved alternates until the next disconnect.
    private var learnedAlternates: [String]?
    /// When this phone last heard from the Mac (a connection, a refreshed list); what the offline line states.
    @Published var lastSyncedAt: Date?
    /// The network path as the monitor last saw it; prefetch checks it for Low Data Mode and metered links.
    var currentPath: NWPath?
    var prefetchTask: Task<Void, Never>?
    /// Tries waiting messages again while the connection stands (`retryOutboxWhileConnected`).
    var outboxRetry: Task<Void, Never>?
    /// Bumped by `disconnect`: a reply that finds it changed answers for a Mac this client has left.
    private(set) var hostEpoch = 0
    /// True while iOS runs an app refresh (`OfflineBackgroundRefresh`): the prefetch may run out of sight.
    var inRefreshWindow = false
    @Published var state = CompanionState() {
        didSet { heldTranscript = HeldTranscript.after(state, shown: displayedSessionId, current: heldTranscript) }
    }
    /// The newest transcript the stream delivered for the chat on screen; drawn while the stream carries
    /// another chat (`TranscriptSource`).
    private(set) var heldTranscript: HeldTranscript?
    /// Which runtime patch baseline `state` holds (`StateStreamRevision`).
    var stateRevision = StateStreamRevision()
    @Published var sessions: [SessionSummary] = []
    /// The Mac's project list (`listProjects`); nil until the first reply.
    @Published private(set) var projectCatalog: [ChatProjectEntry]?
    /// The Design tab's folder names by id (`listProjects`), and the Mac's design chats: what the Designs page reads.
    @Published private(set) var designFolderNames: [String: String] = [:]
    @Published private(set) var designChats: [SessionSummary] = []
    /// Content handed over by the Share Extension, waiting to be dropped into a chat.
    @Published var pendingShare: PendingShare?
    /// A pairing link opened from outside the app, waiting for the Add Mac sheet.
    @Published var pendingPairing: PendingPairing?
    /// The chat on screen = envelope `sessionId` of scoped actions. Not
    /// `state.sessionId`: another client can move the runtime's focus.
    private(set) var displayedSessionId: String?
    /// The code chat the shell shows (it lives on its repo's surface, not on this client): never notified about.
    var shownCodeSessionId: String?
    /// The chat the user is reading, whichever surface it is on.
    var onScreenSessionId: String? { shownCodeSessionId ?? displayedSessionId }
    /// Local notifications for waiting, failed and finished runs (see `CompanionNotifier`).
    let notifier: CompanionNotifier
    /// The runtime's `notificationLevel` setting (`off` / `important` / `all`); nil reads as `all`.
    private(set) var notificationLevelSetting: String?
    /// A chat a tapped notification asks to open.
    @Published var pendingOpenSessionId: String?

    /// The runtime this client talks to; the code surface of one repo reuses every chat method unchanged.
    let surface: RuntimeSurface
    /// Why this surface refused the last connect (a code runtime that is off or not started); nil while it answers.
    @Published private(set) var refusal: SurfaceRefusal?

    init(surface: RuntimeSurface = .chat) {
        self.surface = surface
        // Only the app's own client answers notification taps; see `CompanionNotifier.init`.
        notifier = CompanionNotifier(ownsDelegate: !surface.isCode)
        session = Self.makeSession(pin: pin, control: false)
        controlSession = Self.makeSession(pin: pin, control: true)
        // Show the last-known chat list immediately, before any connection.
        if !surface.isCode { sessions = ChatCache.loadSessions().filter { !$0.isDesignProject } }
        notifier.onOpenSession = { [weak self] id in self?.pendingOpenSessionId = id }
    }

    /// Largest single socket message the Companion accepts: the runtime's
    /// `IPC_WEBSOCKET_MESSAGE_BYTE_BUDGET`, which bounds every `state` frame
    /// on the server (Foundation's own default is 1 MiB). It caps one frame,
    /// not throughput.
    static let ipcMaximumMessageBytes = 64 * 1_048_576

    private(set) var baseURL: URL?
    private(set) var token: String = ""
    var wsTask: URLSessionWebSocketTask?
    private var lastHost: CompanionHost?
    var reconnectAttempts = 0
    private var reconnectTask: Task<Void, Never>?
    /// True while a backoff sleep is pending (status reads `.connecting`, but
    /// no request is in flight) — a foreground/network nudge may cut it short.
    private var backoffPending = false
    /// Bumped by every `connect` and `disconnect`; an attempt that finds it
    /// changed after an await belongs to a host or attempt that was replaced.
    private var connectGeneration = 0
    private var pingTask: Task<Void, Never>?
    private var sessionsRefresh: Task<Void, Never>?
    private var sessionsRefreshPending = false
    /// Trailing debounce for the offline transcript cache: a state frame can
    /// arrive many times a second and each save re-encodes the whole chat.
    var cacheSaveTask: Task<Void, Never>?
    var cachePending = ChatCachePending()
    /// True once the user connected to a host — drives auto-reconnect on drops
    /// and network changes. Cleared only on explicit disconnect.
    private(set) var shouldStayConnected = false
    private var pathMonitor: NWPathMonitor?
    private var checkingLiveness = false
    /// Every connection of this client checks the Mac's pinned certificate.
    private let pin = PinnedSessionDelegate()
    let session: URLSession
    /// Control lane (`controlLaneMethods`): Stop, approvals and answers get
    /// their own connections so they never queue behind slow actions.
    private let controlSession: URLSession

    /// The session page views fetch through, so they reach the same, pinned Mac.
    var pinnedSession: URLSession { session }
    /// The certificate fingerprint this client trusts; connections of their own (speech) check it too.
    var pinnedFingerprint: String? { lastHost?.fingerprint }

    private static func makeSession(pin: PinnedSessionDelegate, control: Bool) -> URLSession {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        // A closed Mokun answers "connection refused" on a satisfied path; waiting for connectivity would
        // park that request for the default seven-day resource timeout and starve the reconnect backoff.
        // Offline is the path monitor's job.
        config.waitsForConnectivity = false
        if control { config.httpMaximumConnectionsPerHost = 2 }
        UiLocaleHeader.apply(to: config)
        return URLSession(configuration: config, delegate: pin, delegateQueue: nil)
    }

    // MARK: - Connect

    /// Entry point for the session list: moving to another Mac drops the
    /// previous host's state first, so its chats never show under the new name.
    func ensureConnected(host: CompanionHost, token: String) async {
        if let lastHost, lastHost.id != host.id || lastHost.baseURL != host.baseURL {
            disconnect()
        }
        guard status != .connected else { return }
        await connect(host: host, token: token)
    }

    func connect(host: CompanionHost, token: String) async {
        reconnectTask?.cancel(); reconnectTask = nil
        backoffPending = false
        connectGeneration += 1
        let generation = connectGeneration
        teardownSocket()
        activateOfflineCache(for: host)
        guard !host.needsPairing, var hostURL = URL(string: host.baseURL) else {
            shouldStayConnected = false
            status = .failed(String(localized: "This \(HostKind.current.name) must be paired again. Remove it and scan the new code in Settings → Companion app."))
            return
        }
        refusal = nil
        pin.pin(host.fingerprint)
        let winner = await raceEndpoints(of: host, token: token)
        guard generation == connectGeneration else { return }
        if let winner, let winnerURL = URL(string: winner) {
            hostURL = winnerURL
            preferredOrigin = winner
        }
        // A losing candidate with another certificate must not turn the real probe's failure into a pin stop.
        pin.pin(host.fingerprint)
        let url = surface.baseURL(host: hostURL)
        baseURL = url
        self.token = token
        lastHost = host
        setHostKind(host.kind, of: host.id, report: false)
        shouldStayConnected = true
        startPathMonitor()
        if case .connected = status {} else { status = .connecting }
        do {
            // A code surface is probed at its state route: that is what the proxy's refusals guard.
            var req = URLRequest(url: url.appendingPathComponent(surface.isCode ? "api/state" : "health"))
            req.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
            let (healthBody, resp) = try await session.data(for: req)
            guard generation == connectGeneration else { return }
            guard let http = resp as? HTTPURLResponse else {
                scheduleReconnect(reason: "No response from \(HostKind.current.name).")
                return
            }
            switch http.statusCode {
            case 200:
                if !surface.isCode {
                    setHostKind(HostKind.parse(health: healthBody), of: host.id, report: true)
                    learnEndpoints(from: healthBody, of: host)
                }
            case 403 where surface.isCode, 503 where surface.isCode:
                refuseSurface(SurfaceRefusal.decode(status: http.statusCode, body: healthBody))
                return
            case 401:
                // Auth is a hard stop — retrying won't help until the token
                // changes. Tear the path monitor down too (only disconnect()
                // otherwise cancels it) so it doesn't linger past the give-up.
                shouldStayConnected = false
                pathMonitor?.cancel(); pathMonitor = nil
                status = .failed(String(localized: "This iPhone is no longer paired with the \(HostKind.current.name) (401). Remove the \(HostKind.current.name) and pair again from Settings → Companion app."))
                return
            case 429:
                // Locked out; back off and retry (the lockout clears after minutes).
                scheduleReconnect(reason: "Too many attempts — the \(HostKind.current.name) locked this address briefly.")
                return
            default:
                scheduleReconnect(reason: "\(HostKind.current.name) answered with status \(http.statusCode).")
                return
            }
            // The runtime's phone view may show another chat by now (it restarted, another device opened one):
            // the chat on screen is focused before the socket opens, so its first frame is that transcript.
            if let shown = displayedSessionId {
                _ = await postAction("switchSession", params: ["id": shown], sessionId: nil)
                guard generation == connectGeneration else { return }
            }
            openWebSocket()
            status = .connected
            isRetrying = false
            await refreshSessions()
            await refreshNotificationLevel()
            afterConnect()
        } catch {
            guard generation == connectGeneration else { return }
            if pin.didReject {
                // A different certificate answered: retrying cannot make it the paired Mac.
                shouldStayConnected = false
                pathMonitor?.cancel(); pathMonitor = nil
                status = .failed(String(localized: "The \(HostKind.current.name)'s certificate is not the one this iPhone paired with. Remove the \(HostKind.current.name) and pair again."))
                return
            }
            // Network hiccup — keep the last state visible and keep retrying.
            scheduleReconnect(reason: "Cannot reach the \(HostKind.current.name) (\(error.localizedDescription)).")
        }
    }

    /// The code surface's proxy said no: stop retrying until the host view decides (wake, or give up).
    private func refuseSurface(_ reason: SurfaceRefusal) {
        shouldStayConnected = false
        pathMonitor?.cancel(); pathMonitor = nil
        refusal = reason
        status = .failed(reason.summary)
    }

    private func learnEndpoints(from health: Data, of host: CompanionHost) {
        guard let listed = CompanionEndpoints.decode(health: health) else { return }
        let alternates = CompanionEndpoints.learned(
            listed, keeping: learnedAlternates ?? host.alternateURLs, excluding: host.baseURL)
        learnedAlternates = alternates
        if alternates != host.alternateURLs { onHostEndpoints?(host.id, alternates) }
    }

    /// The origin to use when the host has more than one: nil to keep the paired one.
    private func raceEndpoints(of host: CompanionHost, token: String) async -> String? {
        let origins = CompanionEndpoints.candidates(
            baseURL: host.baseURL, alternates: learnedAlternates ?? host.alternateURLs, lastWorking: preferredOrigin)
        guard origins.count > 1 else { return nil }
        let path = surface.isCode ? "api/state" : "health"
        let surface = surface, session = session
        return await CompanionEndpoints.firstAnswering(origins) { origin in
            guard let base = URL(string: origin) else { return false }
            var req = URLRequest(url: surface.baseURL(host: base).appendingPathComponent(path))
            req.timeoutInterval = CompanionEndpoints.probeTimeout
            req.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
            return (try? await session.data(for: req)).map { $0.1 is HTTPURLResponse } ?? false
        }
    }

    private func setHostKind(_ kind: HostKind, of hostId: UUID, report: Bool) {
        hostKind = kind
        HostKind.current = kind
        if report { onHostKind?(hostId, kind) }
    }

    /// Tear down just the socket + ping, keeping the last state visible (used on
    /// reconnect so the chat doesn't blank out).
    private func teardownSocket() {
        pingTask?.cancel(); pingTask = nil
        wsTask?.cancel(with: .goingAway, reason: nil)
        wsTask = nil
        // The next socket opens with its own full frame; a restarted runtime counts from 1 again.
        stateRevision.reset()
    }

    /// Explicit disconnect (host switch / user action): stop retrying + clear.
    func disconnect() {
        shouldStayConnected = false
        connectGeneration += 1
        hostEpoch += 1
        backoffPending = false
        reconnectTask?.cancel(); reconnectTask = nil
        prefetchTask?.cancel(); prefetchTask = nil
        outboxRetry?.cancel(); outboxRetry = nil
        sessionsRefresh?.cancel(); sessionsRefresh = nil
        sessionsRefreshPending = false
        // Dropped, not written: the cache may already belong to the next Mac.
        cacheSaveTask?.cancel(); cacheSaveTask = nil
        cachePending = ChatCachePending()
        baseURL = nil
        token = ""
        lastSyncedAt = nil
        lastHost = nil
        preferredOrigin = nil
        learnedAlternates = nil
        pathMonitor?.cancel(); pathMonitor = nil
        teardownSocket()
        status = .idle
        isRetrying = false
        state = CompanionState()
        heldTranscript = nil
        sessions = []
        projectCatalog = nil
        designChats = []
        designFolderNames = [:]
        displayedSessionId = nil
        // Attachment ids belong to the host we just left.
        composerAttachments = [:]
        notifier.forgetConnection()
    }

    /// Called when the app returns to the foreground: backgrounding kills the
    /// WebSocket, and a fresh connect gets a full state snapshot back.
    func reconnectIfNeeded() async {
        guard let lastHost, status != .connecting || backoffPending else { return }
        if case .connected = status, wsTask != nil {
            await checkLiveness()
            return
        }
        reconnectAttempts = 0  // a manual/foreground nudge resets the backoff
        await connect(host: lastHost, token: token)
    }

    /// Full stop for a client that is thrown away (a code surface the user left): also releases the
    /// URL sessions, which hold their delegate until invalidated.
    func shutdown() {
        disconnect()
        session.invalidateAndCancel()
        controlSession.invalidateAndCancel()
    }

    // MARK: - Actions

    private func fetchProjectCatalog() async -> [ChatProjectEntry]? {
        let epoch = hostEpoch
        guard let reply = await rawAction("listProjects", params: ChatProjectCatalog.listParams), reply.status == 200,
              epoch == hostEpoch
        else { return nil }
        designFolderNames = ChatProjectEntry.decodeDesignFolderNames(reply: reply.data)
        return ChatProjectEntry.decodeList(reply: reply.data)
    }

    /// One list refresh at a time for socket notices; notices that land meanwhile fold into one more pass.
    func refreshSessionsBesideSocket() {
        guard sessionsRefresh == nil else {
            sessionsRefreshPending = true
            return
        }
        sessionsRefresh = Task { [weak self] in
            repeat {
                self?.sessionsRefreshPending = false
                await self?.refreshSessions()
            } while self?.sessionsRefreshPending == true && !Task.isCancelled
            // A cancelled pass was already replaced by `disconnect`.
            if !Task.isCancelled { self?.sessionsRefresh = nil }
        }
    }

    func refreshSessions() async {
        // Only a reply that names a list replaces the one on screen and in the offline cache.
        let epoch = hostEpoch
        guard let reply = await rawAction("listSessions", params: [:]), epoch == hostEpoch,
              let list = Self.listReply(fromReply: reply.data, status: reply.status) else { return }
        let listed = list.sessions
        // A code surface lists one repo's chats: it has no chat projects and must not
        // overwrite the drawer's cached chat list.
        guard !surface.isCode else {
            sessions = listed
            return
        }
        let catalog = await fetchProjectCatalog() ?? projectCatalog
        guard epoch == hostEpoch else { return }
        applyListing(listed, catalog: catalog, unlisted: list.unlisted)
    }

    /// Takes over a complete chat list the computer answered with: the list on screen and in the cache,
    /// and what the phone keeps for chats that were in the list before and are not any more.
    func applyListing(_ listed: [SessionSummary], catalog: [ChatProjectEntry]?, unlisted: [String]? = nil) {
        let ids = Set(listed.map(\.id))
        let before = sessions + designChats
        let dropped = Self.droppedChats(before, listed: ids, unlisted: unlisted)
        let returned = ids.subtracting(before.map(\.id))
        projectCatalog = catalog
        designChats = listed.filter(\.isDesignProject)
        sessions = ChatProjectCatalog.reconcile(listed, catalog: catalog)
        // A dropped chat is neither written back nor focused again: focusing an unknown id creates it.
        cachePending.drop(dropped)
        if let shown = displayedSessionId, dropped.contains(shown) {
            displayedSessionId = nil
            heldTranscript = nil
        }
        // The next Mac may be selected before this client has left the old one.
        if lastHost == nil || lastHost?.id == ChatCache.activeHost {
            // Before the new list is stored: the old one is the only record of what was listed.
            forgetDropped(dropped, returned: returned)
            ChatCache.saveSessions(sessions)
        }
        lastSyncedAt = Date()
    }

    /// Display a chat and focus it on the runtime. Focus never stops another
    /// chat: a running one keeps going in the background (its row spins).
    func openSession(_ id: String) async {
        displayedSessionId = id
        struct Wrapper: Codable { let success: Bool? }
        let _: Wrapper? = await action("switchSession", params: ["id": id])
        await refreshState()
    }

    func peekSession(_ id: String) async -> [ChatMessage] {
        guard let reply = await rawAction("peekSession", params: ["id": id]) else { return [] }
        return Self.peekedMessages(fromReply: reply.data)
    }

    /// The transcript a `peekSession` reply carries inside its action envelope; empty when it carries none.
    nonisolated static func peekedMessages(fromReply data: Data) -> [ChatMessage] {
        (try? JSONDecoder().decode(ActionEnvelope<PeekResult>.self, from: data))?.result?.messages ?? []
    }

    /// The whole `text` of a user / assistant message the open snapshot cut to a
    /// preview (`textDeferred`); nil when the Mac did not deliver it.
    func fetchFullMessageText(sessionId: String, messageId: String) async -> String? {
        if let reply = await readDetails("fetchMessageDetails", of: sessionId, ["messageId": messageId]),
           reply.status == 200, let text = Self.fullText(fromMessageDetailsReply: reply.data) {
            ChatCache.saveFullText(text, sessionId: sessionId, messageId: messageId)
            return text
        }
        return ChatCache.loadFullText(sessionId: sessionId, messageId: messageId)
    }

    /// The whole output and failure of a tool row whose `detail` carries only previews.
    func fetchFullStepBodies(sessionId: String, messageId: String) async -> (output: String?, failure: String?)? {
        if let reply = await readDetails("fetchMessageDetails", of: sessionId, ["messageId": messageId]),
           reply.status == 200, let bodies = Self.fullStepBodies(fromMessageDetailsReply: reply.data) {
            ChatCache.saveStepBodies(
                ChatCache.StepBodies(output: bodies.output, failure: bodies.failure),
                sessionId: sessionId, messageId: messageId)
            return bodies
        }
        return ChatCache.loadStepBodies(sessionId: sessionId, messageId: messageId).map { ($0.output, $0.failure) }
    }

    nonisolated static func fullStepBodies(fromMessageDetailsReply data: Data) -> (output: String?, failure: String?)? {
        struct Reply: Decodable {
            struct Result: Decodable {
                struct Message: Decodable { let output: String?; let failure: String? }
                let success: Bool?
                let message: Message?
            }
            let result: Result?
        }
        guard let result = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              result.success != false, let message = result.message else { return nil }
        return (message.output, message.failure)
    }

    /// A picture of the chat's workspace for a tool row: tried against the chat's working folder,
    /// then the project workspace. `nil` when it is outside both, gone, or too large.
    func workspaceImage(atPath path: String) async -> UIImage? {
        let cacheKey = "ws|\(displayedSessionId ?? "")|\(path)"
        if let raw = await workspaceFileData(atPath: path, maxBytes: Self.maxWorkspaceImageBytes),
           let decoded = await WorkspaceImageDecoder.image(fromBytes: raw) {
            Self.cacheImage(raw, key: cacheKey)
            return decoded.image
        }
        return ChatCache.loadImage(key: cacheKey).flatMap { WorkspaceImageDecoder.thumbnail($0) }
    }

    /// The bytes of a file of the displayed chat's working folder, else of the project workspace, over
    /// `readWorkspaceFile`; nil when it is outside both, a dot path, gone, or larger than `maxBytes`. Only
    /// a code runtime lets the phone read its repo; the chat surface refuses the call.
    func workspaceFileData(atPath path: String, maxBytes: Int) async -> Data? {
        guard surface.isCode else { return nil }
        for root in ["working-folder", "workspace"] {
            guard let reply = await rawAction(
                "readWorkspaceFile",
                params: ["path": path, "root": root, "encoding": "base64", "maxBytes": maxBytes]
            ), reply.status == 200, let data = WorkspaceImageDecoder.rawBytes(fromReply: reply.data) else { continue }
            return data
        }
        return nil
    }

    /// Create a new chat. `chatProjectId` names a chat project (the Mac resolves its
    /// folder; the phone never sends a path); nil → the focused project. An incognito
    /// chat is never saved and lives in no project.
    func createSession(chatProjectId: String? = nil,
                       incognito: Bool = false,
                       projectName: String? = nil,
                       projectId: String? = nil,
                       projectIcon: String? = nil,
                       projectColor: String? = nil) async -> SessionSummary? {
        struct CreateResult: Codable { let sessionId: String? }
        struct Wrapper: Codable { let result: CreateResult? }
        var params: [String: Any] = [:]
        if let codeProject = surface.codeProjectId {
            params["projectId"] = codeProject  // the code surface takes this and nothing else
        } else if incognito { params["incognito"] = true } else if let chatProjectId { params["chatProjectId"] = chatProjectId }
        guard let wrapped: Wrapper = await action("createSession", params: params),
              let id = wrapped.result?.sessionId else { return nil }
        displayedSessionId = id
        await refreshState()
        return SessionSummary(
            id: id, title: "New Chat", projectName: projectName, messageCount: 0,
            updatedAt: Date().timeIntervalSince1970 * 1000,
            projectId: projectId ?? surface.codeProjectId, workspaceRoot: nil, kind: surface.isCode ? "code" : "chat",
            projectIcon: projectIcon, projectColor: projectColor, projectPinned: nil
        )
    }

    /// A call whose reply carries nothing the phone reads.
    private func perform(_ method: String, params: [String: Any]) async {
        struct Ignored: Codable {}
        struct Wrapper: Codable { let result: Ignored? }
        let _: Wrapper? = await action(method, params: params)
    }

    func deleteSession(id: String) async {
        await perform("deleteSession", params: ["id": id])
        await refreshSessions()
    }

    /// Archive / pin (non-destructive; a running chat keeps running on the Mac).
    func setSessionArchived(id: String, archived: Bool) async {
        await perform("setSessionArchived", params: ["id": id, "archived": archived])
        await refreshSessions()
    }

    func setSessionPinned(id: String, pinned: Bool) async {
        await perform("setSessionPinned", params: ["id": id, "pinned": pinned])
        await refreshSessions()
    }

    func renameSession(id: String, title: String) async {
        await perform("renameSession", params: ["id": id, "title": title])
        await refreshSessions()
    }

    /// Edit a previous user message and re-run from there. With no new
    /// `attachmentIds` the runtime keeps the original message's attachments.
    func editUserMessage(
        messageId: String, text: String, attachmentIds: [String] = [], sessionId: String
    ) async -> SendResult {
        let reply = await rawAction(
            "editUserMessage",
            params: Self.editMessageParams(messageId: messageId, text: text, attachmentIds: attachmentIds),
            sessionId: sessionId
        )
        return SendResult.decode(from: reply?.data, status: reply?.status)
    }

    /// `provider` names the picker group the model was chosen in; empty on a Mac that lists models flat.
    func setModel(_ model: String, provider: String = "") async {
        var params = ["model": model]
        if !provider.isEmpty { params["provider"] = provider }
        await perform("setModel", params: params)
        await refreshState()
    }

    // MARK: - Attachments (kind-agnostic; the runtime classifies by content)

    /// Chips this client attached and has not sent yet, per session. Other
    /// clients' pending rows in `state.attachments` are never sent from here.
    @Published private(set) var composerAttachments: [String: [AttachmentSummary]] = [:]

    func composerAttachments(for sessionId: String) -> [AttachmentSummary] {
        let own = composerAttachments[sessionId] ?? []
        guard state.sessionId == sessionId, let rows = state.attachments, !rows.isEmpty else { return own }
        // Prefer the runtime's fresher row (status / limitation) for our own ids.
        let byId = Dictionary(rows.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return own.map { byId[$0.id] ?? $0 }
    }

    func setComposerAttachments(_ list: [AttachmentSummary], for sessionId: String) {
        composerAttachments[sessionId] = list.isEmpty ? nil : list
    }

    /// Upload inline bytes (the phone never sends a path). Returns the
    /// runtime's summary or a user-readable rejection.
    func attach(data: Data, filename: String, sessionId: String) async -> AttachResult {
        let reply = await rawAction(
            "attach",
            params: ["data": data.base64EncodedString(), "filename": filename],
            sessionId: sessionId
        )
        let result = AttachResult.decode(from: reply?.data, httpStatus: reply?.status)
        if case .attached(let summary) = result {
            var list = composerAttachments[sessionId] ?? []
            list.append(summary)
            composerAttachments[sessionId] = list
        }
        return result
    }

    func detach(id: String, sessionId: String) async {
        composerAttachments[sessionId]?.removeAll { $0.id == id }
        if composerAttachments[sessionId]?.isEmpty == true { composerAttachments[sessionId] = nil }
        _ = await rawAction("detach", params: ["id": id])
        await refreshState()
    }

    /// Send with exactly this client's attachment ids (empty text is valid
    /// when attachments are present).
    /// `clientMessageId` names this send: the runtime admits it once, so a
    /// send that got no answer (it may have arrived) is retried once with the
    /// same id — never a second message. The caller names the chat: both
    /// attempts go there, whichever chat is on screen by then. No retry once
    /// this client has left the computer the first attempt went to.
    func sendMessage(
        _ text: String, attachmentIds: [String] = [], chatMcpServers: [String] = [],
        clientMessageId: String = UUID().uuidString, sessionId: String
    ) async -> SendResult {
        notifier.requestAuthorizationIfUseful(computerSetting: notificationLevelSetting)
        let params = Self.sendMessageParams(
            text: text, attachmentIds: attachmentIds, chatMcpServers: chatMcpServers,
            clientMessageId: clientMessageId
        )
        let epoch = hostEpoch
        var reply = await rawAction("sendMessage", params: params, sessionId: sessionId)
        if reply == nil, epoch == hostEpoch {
            reply = await rawAction("sendMessage", params: params, sessionId: sessionId)
        }
        return SendResult.ofSend(data: reply?.data, status: reply?.status)
    }

    /// Regenerate the last assistant reply (needs the user/assistant pair ids).
    func regenerateLast() async {
        let messages = state.messages ?? []
        guard let assistant = messages.last(where: { $0.role == "assistant" }),
              let user = messages.last(where: { $0.role == "user" }) else { return }
        struct Wrapper: Codable { let success: Bool? }
        let _: Wrapper? = await action(
            "regenerateResponse",
            params: ["userMessageId": user.id, "assistantMessageId": assistant.id]
        )
    }

    /// `id` is the `pendingUserInput.id` the user answered; the runtime rejects a stale id.
    /// Answer the visible question. In a walked questionnaire `move` says what follows the answer and
    /// `back` shows the previous step instead.
    func resolveUserInput(
        id: String?, submission: UserInputSubmission? = nil, cancelled: Bool = false,
        move: UserInputMove? = nil, back: Bool = false
    ) async {
        struct Wrapper: Codable { let success: Bool? }
        var params: [String: Any] = ["cancelled": cancelled]
        if let id { params["id"] = id }
        if let move { params["then"] = move.rawValue }
        if back { params["back"] = true }
        if let submission {
            params["answer"] = submission.answer
            if let optionId = submission.optionId { params["optionId"] = optionId }
            if let optionIds = submission.optionIds { params["optionIds"] = optionIds }
            if let customText = submission.customText { params["customText"] = customText }
        }
        let _: Wrapper? = await action("resolveUserInput", params: params)
        await refreshState()
    }

    func stopGeneration() async {
        struct Wrapper: Codable { let success: Bool? }
        let _: Wrapper? = await action("cancel", params: [:])
    }

    /// Continue an interrupted, stopped or failed run. The runtime refuses
    /// (`success: false`) when nothing is resumable; the flag decides whether
    /// the button exists at all. Returns whether the runtime accepted it.
    func resumeGeneration() async -> Bool {
        let reply: ActionReply? = await action("resume", params: [:])
        await refreshState()
        return ActionReply.refusal(of: reply) == nil
    }

    // MARK: - Composer queue (follow-ups queued while a turn runs)

    /// Reply shape of the queue and approval-mode methods:
    /// `{ result: { success, reason? } }`.
    struct ActionReply: Codable {
        struct Result: Codable { let success: Bool?; let reason: String? }
        let result: Result?

        /// The runtime's refusal reason, `no_reply` when the Mac never
        /// answered, or nil on success.
        nonisolated static func refusal(of reply: ActionReply?) -> String? {
            guard let result = reply?.result else { return "no_reply" }
            return result.success == true ? nil : (result.reason ?? "refused")
        }
    }

    /// Remove one queued follow-up (`id`), or all of them when `id` is nil.
    func removeQueuedFollowUp(id: String?) async {
        let _: ActionReply? = await action(
            "clearComposerQueue", params: Self.composerQueueParams(id: id))
        await refreshState()
    }

    /// Edit one queued follow-up in place (`id` nil = the first in line).
    func updateQueuedFollowUp(id: String?, text: String) async {
        var params = Self.composerQueueParams(id: id)
        params["text"] = text
        let _: ActionReply? = await action("updateComposerQueue", params: params)
        await refreshState()
    }

    /// Hand a queued follow-up to the running agent at its next turn
    /// boundary. Returns the runtime's refusal reason (e.g.
    /// `attachments_after_run`), or nil on success.
    func steerQueuedFollowUp(id: String) async -> String? {
        let reply: ActionReply? = await action(
            "steerComposerQueue", params: Self.composerQueueParams(id: id))
        await refreshState()
        return ActionReply.refusal(of: reply)
    }

    nonisolated static func composerQueueParams(id: String?) -> [String: Any] {
        guard let id, !id.isEmpty else { return [:] }
        return ["id": id]
    }

    // MARK: - Approval mode (per chat)

    /// Switch the displayed chat's approval mode. Returns the runtime's
    /// refusal reason, or nil on success. The new mode arrives in the next
    /// full state broadcast (the key is not patchable).
    func setApprovalMode(_ mode: CompanionApprovalMode) async -> String? {
        let reply: ActionReply? = await action(
            "setApprovalMode", params: Self.approvalModeParams(mode))
        await refreshState()
        return ActionReply.refusal(of: reply)
    }

    nonisolated static func approvalModeParams(_ mode: CompanionApprovalMode) -> [String: Any] {
        ["mode": mode.rawValue]
    }

    /// Answers the plan-approval card on a plan-mode turn (session-scoped).
    /// The Mac owns the decision: approve leaves plan mode and admits the
    /// proceed turn; request_changes stays in plan mode and sends the feedback.
    func resolvePlanApproval(
        messageId: String?, decision: PlanApprovalDecision, feedback: String?
    ) async -> String? {
        let reply: ActionReply? = await action(
            "resolvePlanApproval", params: Self.planApprovalParams(
                messageId: messageId, decision: decision, feedback: feedback))
        await refreshState()
        return ActionReply.refusal(of: reply)
    }

    nonisolated static func planApprovalParams(
        messageId: String?, decision: PlanApprovalDecision, feedback: String?
    ) -> [String: Any] {
        var params: [String: Any] = ["decision": decision.rawValue]
        if let messageId { params["messageId"] = messageId }
        if let feedback { params["feedback"] = feedback }
        return params
    }

    // MARK: - E-mail drafts

    /// `updateEmailDraft` reply: `{ result: { success, reason? / error?, mailtoUrl? } }`.
    struct EmailDraftReply: Codable {
        struct Result: Codable {
            let success: Bool?
            let reason: String?
            let error: String?
            let mailtoUrl: String?
        }
        let result: Result?

        nonisolated static func saveResult(of reply: EmailDraftReply?) -> EmailDraftSaveResult {
            guard let result = reply?.result else {
                return EmailDraftSaveResult(success: false, reason: String(localized: "The \(HostKind.current.name) did not answer."))
            }
            return EmailDraftSaveResult(
                success: result.success == true,
                reason: result.reason ?? result.error,
                mailtoUrl: result.mailtoUrl
            )
        }
    }

    /// Stores the edited fields on a `draft_email` row (session-scoped). The
    /// edit stays presentation-only on the Mac; the reply carries the
    /// runtime-built `mailto:` URL, the only mail encoder.
    func updateEmailDraft(messageId: String, draft: EmailDraftFields) async -> EmailDraftSaveResult {
        let reply: EmailDraftReply? = await action(
            "updateEmailDraft", params: ["messageId": messageId, "draft": draft.wireParams])
        return EmailDraftReply.saveResult(of: reply)
    }

    // MARK: - Thinking mode

    /// The stored app setting: a level id of any model (`off`, `high`, …) or a legacy `auto`/`fast`/`deep`.
    /// `ChatThinkingChoices.effectiveMode` maps it onto the active model for display.
    @Published var chatThinkingMode: String = "auto"

    func refreshNotificationLevel() async {
        struct Settings: Codable { let notificationLevel: String? }
        struct Wrapper: Codable { let result: Settings? }
        if let wrapped: Wrapper = await action("getSettings", params: [:]) {
            notificationLevelSetting = wrapped.result?.notificationLevel
        }
    }

    func refreshThinkingMode() async {
        struct Settings: Codable { let chatThinkingMode: String? }
        struct Wrapper: Codable { let result: Settings? }
        if let wrapped: Wrapper = await action("getSettings", params: [:]),
           let mode = wrapped.result?.chatThinkingMode?.trimmingCharacters(in: .whitespaces), !mode.isEmpty {
            chatThinkingMode = mode
        }
    }

    func setThinkingMode(_ mode: String) async {
        let previous = chatThinkingMode
        chatThinkingMode = mode  // optimistic
        struct Success: Codable { let success: Bool? }
        struct Wrapper: Codable { let result: Success? }
        let wrapped: Wrapper? = await action("setChatThinkingMode", params: ["mode": mode])
        if wrapped?.result?.success != true { chatThinkingMode = previous }
    }

    // MARK: - MCP

    /// Connected MCP servers on the Mac (chat surface): global + the project's
    /// own `.mokun/mcp.json` when `workspaceRoot` is given.
    func listMcpServers(workspaceRoot: String? = nil) async -> [McpServer] {
        struct Wrapper: Codable { let result: McpServerListResult? }
        var params: [String: Any] = [:]
        if let workspaceRoot { params["workspaceRoot"] = workspaceRoot }
        if let wrapped: Wrapper = await action("listMcpServers", params: params) {
            return wrapped.result?.servers ?? []
        }
        return []
    }

    // MARK: - Commands / skills

    func listCommands() async -> [CommandHint] {
        struct Wrapper: Codable { let result: CommandListResult? }
        if let wrapped: Wrapper = await action("listComposerCommands", params: [:]) {
            return wrapped.result?.commands ?? []
        }
        return []
    }

    // MARK: - Plumbing

    private func action<T: Codable>(_ method: String, params: [String: Any]) async -> T? {
        guard let reply = await rawAction(method, params: params) else { return nil }
        return Self.answer(T.self, from: reply.data, status: reply.status)
    }

    /// POST one IPC action; nil when the request never got an answer, or an ending runtime refused it.
    /// The runtime rejects an envelope without a non-empty `id` (400). Scoped
    /// methods name `sessionId` (default: the displayed chat); the displayed
    /// chat, if the runtime released it meanwhile, is focused again and the
    /// action retried once (`refocusesOnNotOpen`).
    func rawAction(
        _ method: String, params: [String: Any], sessionId: String? = nil
    ) async -> (data: Data, status: Int)? {
        let target = sessionId ?? displayedSessionId
        let reply = await postAction(method, params: params, sessionId: target)
        guard let reply, let target, Self.sessionScopedMethods.contains(method),
              Self.refocusesOnNotOpen(target: target, shown: displayedSessionId),
              Self.isSessionNotOpenReply(reply.data, status: reply.status) else { return reply }
        _ = await postAction("switchSession", params: ["id": target], sessionId: nil)
        return await postAction(method, params: params, sessionId: target)
    }

    private func postAction(
        _ method: String, params: [String: Any], sessionId: String?
    ) async -> (data: Data, status: Int)? {
        guard let baseURL else { return nil }
        var req = URLRequest(url: baseURL.appendingPathComponent("api/action"))
        req.httpMethod = "POST"
        req.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(
            withJSONObject: Self.actionEnvelope(method: method, params: params, sessionId: sessionId)
        )
        let lane = Self.controlLaneMethods.contains(method) ? controlSession : session
        guard let (data, response) = try? await lane.data(for: req) else { return nil }
        let code = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard !Self.isRuntimeEnding(data, status: code) else {
            if status == .connected { scheduleReconnect(reason: "The \(HostKind.current.name) is restarting.") }
            return nil
        }
        return (data, code)
    }

    /// Keep trying to reconnect with capped exponential backoff — never a hard
    /// give-up while the user wants to stay connected. The last state stays on
    /// screen; the banner shows we're reconnecting. `reason` is informational.
    func scheduleReconnect(reason: String? = nil) {
        guard shouldStayConnected, let lastHost else { return }
        teardownSocket()
        reconnectAttempts += 1
        let delay = ReconnectBackoff.delay(attempt: reconnectAttempts)
        status = .connecting
        isRetrying = true
        backoffPending = true
        reconnectTask?.cancel()
        reconnectTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delay))
            guard let self, !Task.isCancelled, self.shouldStayConnected,
                  self.lastHost == lastHost else { return }
            // connect() cancels `reconnectTask`; detach this task first so it
            // does not cancel its own in-flight request.
            self.reconnectTask = nil
            await self.connect(host: lastHost, token: self.token)
        }
    }

    private func openWebSocket() {
        guard let baseURL, var comps = URLComponents(url: baseURL, resolvingAgainstBaseURL: false) else {
            return
        }
        comps.scheme = comps.scheme == "https" ? "wss" : "ws"
        guard let wsURL = comps.url else { return }
        // Token in the upgrade header, not the query string: a URL ends up in
        // proxy/server logs and crash reports, a header does not.
        var request = URLRequest(url: wsURL)
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        let task = session.webSocketTask(with: request)
        task.maximumMessageSize = Self.ipcMaximumMessageBytes
        wsTask = task
        task.resume()
        receiveLoop(task)
        startPing(task)
    }

    /// Keep-alive: a dead TCP connection (dropped Wi-Fi, Mac slept) often won't
    /// surface a receive error for a while. A periodic ping detects it fast and
    /// triggers a reconnect.
    private func startPing(_ task: URLSessionWebSocketTask) {
        pingTask?.cancel()
        pingTask = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(for: SocketKeepAlive.pingInterval)
                guard let self, !Task.isCancelled, self.wsTask === task else { return }
                let ok = await Self.ping(task)
                if !ok {
                    await MainActor.run {
                        guard self.wsTask === task else { return }
                        self.scheduleReconnect(reason: "Keep-alive failed.")
                    }
                    return
                }
            }
        }
    }

    private nonisolated static func ping(_ task: URLSessionWebSocketTask) async -> Bool {
        await withCheckedContinuation { (cont: CheckedContinuation<Bool, Never>) in
            // The pong handler can run again when the socket closes, and on a half-closed
            // socket it never runs: the first of pong and deadline decides.
            let answered = OSAllocatedUnfairLock(initialState: false)
            let decide: @Sendable (Bool) -> Void = { alive in
                let first = answered.withLock { done in
                    defer { done = true }
                    return !done
                }
                if first { cont.resume(returning: alive) }
            }
            task.sendPing { error in decide(error == nil) }
            Task {
                try? await Task.sleep(for: SocketKeepAlive.pongDeadline)
                decide(false)
            }
        }
    }

    /// An immediate ping for a socket the network or the app lifecycle may have killed silently
    /// (Wi-Fi to cellular, foreground return); a dead one reconnects now, not at the next 20 s ping.
    func checkLiveness() async {
        guard !checkingLiveness, let task = wsTask, case .connected = status else { return }
        checkingLiveness = true
        defer { checkingLiveness = false }
        let alive = await Self.ping(task)
        guard !alive, wsTask === task else { return }
        scheduleReconnect(reason: "Keep-alive failed.")
    }

    /// Reconnect as soon as the network comes back (Wi-Fi/cellular/Tailscale
    /// path changes) instead of waiting out the backoff.
    private func startPathMonitor() {
        guard pathMonitor == nil else { return }
        let monitor = NWPathMonitor()
        pathMonitor = monitor
        monitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor [weak self] in self?.currentPath = path }
            guard path.status == .satisfied else { return }
            Task { @MainActor [weak self] in
                guard let self, self.shouldStayConnected else { return }
                if case .connected = self.status, self.wsTask != nil {
                    await self.checkLiveness()
                    return
                }
                self.reconnectAttempts = 0
                await self.reconnectIfNeeded()
            }
        }
        monitor.start(queue: DispatchQueue(label: "dev.mokun.companion.path"))
    }
}

/// Socket keep-alive timing. The Mac pings every 30 s and drops a socket that misses one, so a link
/// that stops answering is gone on its side within a minute; the phone notices within one interval
/// plus the deadline instead of showing a frozen run until the OS reports the reset.
enum SocketKeepAlive {
    static let pingInterval: Duration = .seconds(20)
    /// A pong on a live link takes milliseconds, even over cellular and Tailscale.
    static let pongDeadline: Duration = .seconds(10)
}
