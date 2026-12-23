// Services/MokunAPIService.swift
// IPC client for communicating with the Node.js runtime

import MokunGUIKit
import Foundation
import Observation

/// `@MainActor` for the whole service.
///
/// Observable UI state is read by SwiftUI and written from WebSocket and
/// URLSession callbacks. Writers hop to MainActor; isolating the type makes
/// that invariant checkable under Swift 6 complete concurrency.
@MainActor
@Observable
final class MokunAPIService {
    static let shared = MokunAPIService()

    var baseURL: String = ""
    var webSocketURL: String = ""
    var authToken: String = ""
    let session: URLSession
    /// Control lane (`IpcActionLane`): Stop, approvals and answers ride their
    /// own connection pool with a short timeout, so they never queue behind
    /// slow actions or the WebSocket on `session`'s per-host connections.
    let controlSession: URLSession
    /// Live-view lane (`IpcActionLane`): the browser pane's frame long poll
    /// and its input stream, kept off the action pool they would flood.
    let liveViewSession: URLSession
    let terminalSession: URLSession
    var webSocketTask: URLSessionWebSocketTask?

    @ObservationIgnored private var storedState: AgentState?

    // Readers subscribe to the narrowest accessor that serves what they show; a
    // patch notifies only the groups it touches (`AgentStatePatchPlane.Group`).

    /// The live runtime state: chrome, composer and transcript. Not woken by
    /// streaming, live-turn, session-activity or workspace patches — those
    /// fields are read through `turnState`, `liveState`, `liveTurn`,
    /// `sessionActivity` and `workspace`, so the app shell stops re-rendering per
    /// token and per rail step.
    var currentState: AgentState? {
        get {
            subscribe(to: .state)
            subscribe(to: .transcript)
            return storedState
        }
        set {
            let changed = AgentStatePatchPlane.changedGroups(from: storedState, to: newValue)
            notifying(changed) { storedState = newValue }
            let nextScope = newValue.map(SessionScope.init)
            if nextScope != scope { scope = nextScope }
            publishTranscriptFacts()
            publishChildDrafts()
            publishStreamingEdges()
        }
    }

    /// The whole state, subscribed to every group. Views that render streaming
    /// bodies or live telemetry read this.
    var liveState: AgentState? {
        for group in AgentStatePatchPlane.Group.allCases { subscribe(to: group) }
        return storedState
    }

    /// What the running turn's rows show: chrome, transcript, rail and the
    /// streaming bodies — not the workspace or the other chats' activity. Woken
    /// per token, so only the live host of the transcript reads it.
    var turnState: AgentState? {
        for group in [AgentStatePatchPlane.Group.state, .transcript, .streaming, .liveTurn] { subscribe(to: group) }
        return storedState
    }

    /// The whole state, subscribed to nothing: for event handlers that read it
    /// once. A body that reads it is never woken, so views use the accessors above.
    var stateSnapshot: AgentState? { storedState }

    /// `currentState` without the transcript: composer and chrome readers are not
    /// woken by message patches. Never read `messages`, `todos` or
    /// `transcriptOlderAvailable` through it (`ObservationAccessorGuardTests`).
    var chromeState: AgentState? {
        subscribe(to: .state)
        return storedState
    }

    var liveTurn: LiveTurnProjection {
        subscribe(to: .liveTurn)
        return storedState.map(LiveTurnProjection.init) ?? .idle
    }

    var sessionActivity: [String: SessionActivity] {
        subscribe(to: .sessionActivity)
        return storedState?.sessionActivity ?? [:]
    }

    /// Chats whose run completed in the background and that were not opened since.
    var unseenCompletions: Set<String> {
        subscribe(to: .sessionActivity)
        return Set(storedState?.unseenCompletions ?? [])
    }

    var workspace: WorkspaceProjection {
        subscribe(to: .workspace)
        return storedState.map(WorkspaceProjection.init) ?? .empty
    }

    /// Who the state belongs to; moves only when the chat or folder does.
    private(set) var scope: SessionScope?
    /// Derived from the transcript and plan once per change, not per body.
    private(set) var transcriptFacts = TranscriptFacts()
    /// The pages sub-agents are writing right now (`DesignDraftPreview.children`); moves only when a draft does.
    private(set) var childDrafts: [DesignDraftStep] = []
    /// The per-token stream as edge values: moves when an answer starts or ends,
    /// not per token, so a reader that needs only the edge is not woken by it.
    private(set) var streamingEdges = StreamingEdges()

    private var transcriptPatches: Bool { false }

    private func subscribe(to group: AgentStatePatchPlane.Group) {
        switch group {
        case .state: access(keyPath: \.currentState)
        case .transcript: access(keyPath: \.transcriptPatches)
        case .streaming: access(keyPath: \.liveState)
        case .liveTurn: access(keyPath: \.liveTurn)
        case .sessionActivity: access(keyPath: \.sessionActivity)
        case .workspace: access(keyPath: \.workspace)
        }
    }

    /// Runs `body` as one change that wakes the readers of every group in `groups`.
    private func notifying(_ groups: [AgentStatePatchPlane.Group], _ body: () -> Void) {
        guard let group = groups.first else { return body() }
        let rest = Array(groups.dropFirst())
        switch group {
        case .state: withMutation(keyPath: \.currentState) { notifying(rest, body) }
        case .transcript: withMutation(keyPath: \.transcriptPatches) { notifying(rest, body) }
        case .streaming: withMutation(keyPath: \.liveState) { notifying(rest, body) }
        case .liveTurn: withMutation(keyPath: \.liveTurn) { notifying(rest, body) }
        case .sessionActivity: withMutation(keyPath: \.sessionActivity) { notifying(rest, body) }
        case .workspace: withMutation(keyPath: \.workspace) { notifying(rest, body) }
        }
    }

    private func publishChildDrafts() {
        let drafts = storedState.map { DesignDraftPreview.children(in: $0.messages) } ?? []
        if drafts != childDrafts { childDrafts = drafts }
    }

    private func publishTranscriptFacts() {
        let facts = storedState.map(TranscriptFacts.init) ?? TranscriptFacts()
        if facts != transcriptFacts { transcriptFacts = facts }
    }

    private func publishStreamingEdges() {
        let edges = storedState.map(StreamingEdges.init) ?? StreamingEdges()
        if edges != streamingEdges { streamingEdges = edges }
    }

    /// The chat's files, rebuilt only when the transcript facts or the listing moved.
    func fileCatalog(listing: ChatFilesListing?) -> ChatFileCatalog {
        ArtifactCatalog.collect(from: storedState, listing: listing, fingerprint: transcriptFacts.catalogFingerprint)
    }

    /// In-place patch (no copy of the transcript), notifying only the readers
    /// the patch can affect.
    func applyPatchInPlace(_ patch: [String: Any]) {
        guard storedState != nil else { return }
        let groups = AgentStatePatchPlane.groups(touchedBy: patch)
        notifying(groups) { AgentStatePatchPlane.apply(patch, to: &storedState!) }
        if groups.contains(.transcript) {
            publishTranscriptFacts()
            publishChildDrafts()
        }
        if groups.contains(.streaming) { publishStreamingEdges() }
    }

    /// Bumps only when transcript messages change — the timeline rebuild, the
    /// visual plan and the outline key off this, not off live streaming patches
    /// that rewrite `currentState`. Frozen rows key off their own block revision
    /// (`ChatBlockRevisionIndex`), so a bump alone repaints none of them.
    private(set) var historyEpoch: Int = 0
    private var lastHistoryRevision: String = ""
    var isConnected = false
    /// Increments whenever a session is created, renamed, or deleted (from any side).
    var sessionListUpdateCount: Int = 0
    /// Increments when skills are installed, enabled, or disabled.
    var skillListUpdateCount: Int = 0
    /// Messages keyed by sessionId — populated as sessions are visited.
    /// Bounded LRU (see cacheSessionMessages): entries past `sessionCacheLimit`
    /// are evicted oldest-accessed-first and re-fetched on demand.
    var sessionMessageCache: [String: [StoreMessage]] = [:]
    /// Sessions whose last full frame said incognito (they never reach the saved list).
    var incognitoSessionIds: Set<String> = []
    /// LRU access order for sessionMessageCache; most recently used is last.
    var sessionCacheAccessOrder: [String] = []
    /// Visited chats kept paint-ready for an instant switch. Each entry is the
    /// wire viewport (not the full transcript), so the cap is memory-bounded;
    /// 20 covers the working set of a sidebar session without hoarding.
    static let sessionCacheLimit = 20
    /// Hydrated turn bodies from `fetchTurnDetails` (key: "sessionId|turnId").
    var turnDetailsCache = BoundedCache<String, LiveTurnPresentation>(limit: 64)
    /// Hydrated message bodies from `fetchMessageDetails` (key: "sessionId|msg|messageId").
    var messageDetailsCache = BoundedCache<String, MessageDetails>(limit: 256)

    struct MessageDetails {
        var reasoning: String?
        var text: String?
        /// UI-only unified diff from presentation.diff (write tools).
        var diff: String?
        /// The whole tool output / failure of a row whose `detail` carries only a preview.
        var output: String?
        var failure: String?
    }
    /// Most recent runtime error (category + message). Cleared after display.
    var lastRuntimeError: RuntimeError?
    var lastStateDecodeError: String?

    /// The chat on screen — always the runtime's focused chat (`switchSession`
    /// focuses without cancelling, so there is no client-side browse overlay).
    /// Session-scoped actions carry this id in the envelope (L12).
    var displayedSessionId: String? {
        scope?.sessionId
    }

    /// Bump `historyEpoch` only when the transcript identity changes.
    func refreshHistoryIsolationIfNeeded(sessionId: String, messages: [StoreMessage], force: Bool = false) {
        let revision = ChatRenderState.messagesRevision(sessionId: sessionId, messages: messages)
        guard force || revision != lastHistoryRevision else { return }
        lastHistoryRevision = revision
        historyEpoch &+= 1
    }

    func refreshHistoryIsolationFromCurrentState(force: Bool = false) {
        guard let state = storedState else {
            lastHistoryRevision = ""
            historyEpoch &+= 1
            return
        }
        refreshHistoryIsolationIfNeeded(sessionId: state.sessionId, messages: state.messages, force: force)
    }

    /// After a full frame: the epoch moves when another chat, any row of the
    /// same chat or the workspace root the timeline resolves paths against
    /// changed, not for a frame that only carries new live fields.
    func refreshHistoryAfterFullFrame(replacing previous: AgentState?) {
        guard let state = storedState else { return refreshHistoryIsolationFromCurrentState() }
        let unchanged = previous.map {
            $0.sessionId == state.sessionId && $0.workspaceRoot == state.workspaceRoot
                && Self.sameRows($0.messages, state.messages)
        } == true
        refreshHistoryIsolationIfNeeded(sessionId: state.sessionId, messages: state.messages, force: !unchanged)
    }

    /// Row-by-row render identity (`messageRevisionToken`), the same notion of
    /// "changed" the block revisions are built from.
    private static func sameRows(_ lhs: [StoreMessage], _ rhs: [StoreMessage]) -> Bool {
        guard lhs.count == rhs.count else { return false }
        if lhs.withUnsafeBufferPointer({ $0.baseAddress }) == rhs.withUnsafeBufferPointer({ $0.baseAddress }) {
            return true
        }
        return zip(lhs, rhs).allSatisfy {
            ChatRenderState.messageRevisionToken($0) == ChatRenderState.messageRevisionToken($1)
        }
    }

    struct RuntimeError {
        let category: String
        let message: String
    }
    let decoder = JSONDecoder()
    /// Sends the client could not see the end of; see `UnknownSendLedger`.
    var unknownSends = UnknownSendLedger()
    var reconnectTask: Task<Void, Never>?
    var receiveTask: Task<Void, Never>?
    var livenessTask: Task<Void, Never>?
    var webSocketGeneration: UInt64 = 0
    /// Consecutive failed WebSocket receive attempts — drives reconnect backoff.
    var reconnectAttempts: Int = 0
    /// Guards the one-shot HTTP state re-fetch after a decode failure.
    var stateDecodeRetryInFlight = false
    /// Optimistic session-switch gate (see `MokunAPIService+OptimisticSwitch.swift`):
    /// while non-nil, the client is between the switchSession RPC and the full
    /// `state` frame for this id.
    var pendingSwitchSessionId: String?
    /// Bounded exit of the gate: resyncs the state when the settling frame never arrives.
    var switchWatchdog: Task<Void, Never>?
    /// State as it was when the pending chain started — a failed switch restores it.
    var preSwitchState: AgentState?
    /// `statePatch` frames dropped while a switch is pending (a rollback
    /// refetches once when > 0: append deltas were relative to the old transcript).
    var droppedPatchesWhilePending: Int = 0
    /// Which runtime patch baseline this client holds (`StateStreamRevision`).
    @ObservationIgnored var stateRevision = StateStreamRevision()
    private var configuredPort: Int?
    private var configuredToken: String?

    // Panel caches (stale-while-revalidate) — see MokunAPIService+PanelCache.swift
    /// The app-wide settings (a read without `workspaceRoot`); never a chat project's effective values.
    var cachedSettings: AppSettings?
    /// A chat project's effective settings, per project root (`cachedSettings(forProjectRoot:)`).
    var cachedProjectSettings: [String: AppSettings] = [:]
    /// The chat project the settings, skills and MCP panes speak for; see `ChatProject.settingsRoot`.
    var projectScopeRoot: String?
    /// The panes speak for the app itself (`ProjectPaneScope.isApp`), not for the open folder or the shared space.
    var projectScopeIsApp = false
    /// The project the memory and index panes read by name (`ProjectPaneScope.dataRoot`): the shared
    /// space is named by its own root, where `projectScopeRoot` is nil.
    var projectDataRoot: String?
    /// The runtime's provider list (`listProviders`), refreshed with the settings cache.
    var cachedProviderCatalog: [ProviderInfo] = []
    /// Which switches each project overrides, per root ("" is the app level); written by `storeSwitchOrigins`.
    var switchOrigins: [String: SwitchOrigins] = [:]
    /// Per workspace root: project servers differ per chat project (`cachedMcpServers`).
    var cachedMcpServersByRoot: [String: [McpServerInfo]] = [:]
    var cachedSkills: [SkillState]?
    var cachedSkillsRoot: String?
    var cachedSkillsVersion: Int = -1
    var cachedSkillsListUpdateCount: Int = -1
    /// The connected runtime is a chat runtime, whose sidebar reads the all-projects list: the prefetch
    /// after connect warms that key instead of the focused project's.
    var warmsAllProjectSessions = false
    var cachedSessions: [SessionSummary]?
    var cachedSessionsListUpdateCount: Int = -1
    var cachedSessionsWorkspaceRoot: String?
    var cachedMemories: [MemoryRecord]?
    var cachedMemoryStats: MemoryStats?
    var cachedMemoryWorkspaceRoot: String?
    var cachedMemoryQuery = MemoryListQuery()
    let settingsFlight = SingleFlightCache<SettingsSnapshot>()
    let mcpFlight = SingleFlightCache<[McpServerInfo]>()
    let skillsFlight = SingleFlightCache<[SkillState]>()
    let sessionsFlight = SingleFlightCache<[SessionSummary]>()
    let memoriesFlight = SingleFlightCache<(records: [MemoryRecord], stats: MemoryStats?)>()

    private init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 120
        // Every lane tells the runtime which language this app's chrome is in.
        UiLocaleHeader.apply(to: config)
        self.session = URLSession(configuration: config)
        let control = IpcActionLane.controlConfiguration()
        UiLocaleHeader.apply(to: control)
        self.controlSession = URLSession(configuration: control)
        let liveView = IpcActionLane.liveViewConfiguration()
        UiLocaleHeader.apply(to: liveView)
        self.liveViewSession = URLSession(configuration: liveView)
        let terminal = IpcActionLane.terminalConfiguration()
        UiLocaleHeader.apply(to: terminal)
        self.terminalSession = URLSession(configuration: terminal)
        // WebSocket connection deferred until configure(port:) is called
    }

    /// Called by RuntimeManager once the runtime has started and reported its port.
    @MainActor
    func configure(port: Int, token: String) {
        if configuredPort == port, configuredToken == token, webSocketTask != nil {
            return
        }
        configuredPort = port
        configuredToken = token
        baseURL = "http://127.0.0.1:\(port)"
        webSocketURL = "ws://127.0.0.1:\(port)"
        authToken = token
        // Mark disconnected before reconnecting so observers (e.g. SettingsView) see the
        // false→true transition even when isConnected was already true from the previous
        // runtime. Without this, switching modes leaves isConnected=true throughout and
        // the .onChange retry in SettingsView never fires.
        isConnected = false
        // A gate opened on the old runtime never gets its settling frame.
        settleOptimisticSwitch()
        clearPanelCaches()
        connectWebSocket()
        warmPanelCaches()
    }
}

enum APIError: Error, LocalizedError, Equatable {
    case invalidURL
    case serverError(String)
    case decodingError
    case unauthorized(String)
    case rateLimited(String)
    case httpStatus(Int, String)
    /// The runtime's deadline answered before the action finished; it may still complete.
    case outcomeUnknown(String)

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return String(localized: "Invalid URL")
        case .serverError(let message):
            return String(localized: "Server error: \(message)")
        case .decodingError:
            return String(localized: "Failed to decode response")
        case .unauthorized(let message), .rateLimited(let message):
            return message
        case .httpStatus(let status, let message):
            return String(localized: "HTTP \(status): \(message)")
        case .outcomeUnknown:
            return String(localized: "The runtime did not answer in time. The action may still complete.")
        }
    }

    /// A failure that does not say whether the action ran: a gateway deadline, a timeout or a dropped connection.
    static func isOutcomeUnknown(_ error: Error) -> Bool {
        if let api = error as? APIError, case .outcomeUnknown = api { return true }
        guard let url = error as? URLError else { return false }
        return [.timedOut, .networkConnectionLost].contains(url.code)
    }

    /// Maps a non-2xx response to a typed error. The runtime answers
    /// `{ "error": "<text>" }` for rejected auth and bad requests; a body that
    /// is not that envelope falls back to the status code.
    static func fromHTTP(status: Int, body: Data) -> APIError? {
        guard !(200..<300).contains(status) else { return nil }
        if status == 504 {
            return .outcomeUnknown(HTTPURLResponse.localizedString(forStatusCode: status))
        }
        let object = try? JSONSerialization.jsonObject(with: body) as? [String: Any]
        // An action failure answers a full IPC envelope whose `error` is an object.
        if let envelope = (object?["error"] as? [String: Any])?["message"] as? String {
            return .serverError(envelope)
        }
        let message = (object?["error"] as? String) ?? HTTPURLResponse.localizedString(forStatusCode: status)
        switch status {
        case 401, 403: return .unauthorized(message)
        case 429: return .rateLimited(message)
        default: return .httpStatus(status, message)
        }
    }
}
