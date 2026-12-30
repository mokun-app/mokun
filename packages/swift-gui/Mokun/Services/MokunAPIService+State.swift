import MokunGUIKit
import Foundation

extension MokunAPIService {
    /// Fetch the runtime's whole state. A pending optimistic switch owns the
    /// screen — this fetch may be the old session's state and would clobber the
    /// paint — so it only applies with `resolvingSwitch`: a resync that is the
    /// runtime's authoritative answer and settles the switch.
    @discardableResult
    func getState(resolvingSwitch: Bool = false) async throws -> AgentState {
        try await sendingOnceMoreToSuccessor { try await fetchState(resolvingSwitch: resolvingSwitch) }
    }

    private func fetchState(resolvingSwitch: Bool) async throws -> AgentState {
        guard !baseURL.isEmpty, let url = URL(string: "\(baseURL)/api/state") else {
            throw APIError.invalidURL
        }

        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        let (data, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse, let failure = APIError.fromHTTP(status: http.statusCode, body: data) {
            throw failure
        }
        let state = try await Self.decodeState(data)
        let rev = (response as? HTTPURLResponse)?.value(forHTTPHeaderField: StateStreamRevision.header).flatMap(Int.init)
        await MainActor.run { self.applyFetchedState(state, resolvingSwitch: resolvingSwitch, rev: rev) }
        return state
    }

    func applyFetchedState(_ state: AgentState, resolvingSwitch: Bool, rev: Int? = nil) {
        if pendingSwitchSessionId != nil {
            guard resolvingSwitch else { return }
            settleOptimisticSwitch()
            stateRevision.adoptFull(rev: rev)
            applySettlingFrame(state)
        } else if !stateRevision.predates(fullRev: rev) {
            // Else the socket applied newer patches while this request was in flight.
            stateRevision.adoptFull(rev: rev)
            adoptFrame(state)
        }
        // A successful full decode means app and runtime agree again.
        lastStateDecodeError = nil
    }

    /// A full transcript decode belongs off the main actor.
    nonisolated static func decodeState(_ data: Data) async throws -> sending AgentState {
        try JSONDecoder().decode(AgentState.self, from: data)
    }

    func getModels() async throws -> [String] {
        guard !baseURL.isEmpty, let url = URL(string: "\(baseURL)/api/models") else {
            throw APIError.invalidURL
        }

        // The runtime validates the token on every non-OPTIONS request and
        // records an auth failure on each miss; 10 failures inside a minute
        // lock out the whole loopback IPC (incl. WS reconnect) for 5 minutes.
        // A tokenless request here would trip that lockout on every retry.
        var request = URLRequest(url: url)
        request.setValue(authToken, forHTTPHeaderField: "X-Mokun-Token")
        HostTimeZoneHeader.apply(to: &request)
        let (data, _) = try await session.data(for: request)
        let response = try decoder.decode([String: [String]].self, from: data)
        return response["models"] ?? []
    }
}

// MARK: - Projections of the state
//
// What the shell reads instead of the whole `AgentState`: each is built from
// the stored state and owned by one observation group or one change event, so
// a view that shows one of them is woken by that one only.

/// The running turn (`AgentStatePatchPlane.Group.liveTurn`).
struct LiveTurnProjection: Equatable {
    var presentation: LiveTurnPresentation?
    var toolCallRecords: [ToolCallRecord]
    var activeTool: String?
    var activeToolCallId: String?
    var activeSubAgents: [SubAgentInfo]
    var inlineNotice: String?

    static var idle: LiveTurnProjection {
        LiveTurnProjection(
            presentation: nil, toolCallRecords: [], activeTool: nil,
            activeToolCallId: nil, activeSubAgents: [], inlineNotice: nil
        )
    }

    init(
        presentation: LiveTurnPresentation?, toolCallRecords: [ToolCallRecord], activeTool: String?,
        activeToolCallId: String?, activeSubAgents: [SubAgentInfo], inlineNotice: String?
    ) {
        self.presentation = presentation
        self.toolCallRecords = toolCallRecords
        self.activeTool = activeTool
        self.activeToolCallId = activeToolCallId
        self.activeSubAgents = activeSubAgents
        self.inlineNotice = inlineNotice
    }

    init(_ state: AgentState) {
        self.init(
            presentation: state.liveTurnPresentation, toolCallRecords: state.toolCallRecords,
            activeTool: state.activeTool, activeToolCallId: state.activeToolCallId,
            activeSubAgents: state.activeSubAgents, inlineNotice: state.harnessInlineNotice
        )
    }

    /// Names of the tools the turn is running or has run, rail and records alike.
    var toolNames: [String] {
        toolCallRecords.map(\.toolName) + (presentation?.steps.compactMap(\.toolName) ?? [])
    }
}

/// The workspace on disk and its companions (`AgentStatePatchPlane.Group.workspace`).
struct WorkspaceProjection: Equatable {
    var filesRevision: Int
    var folderIndexProgress: FolderIndexProgress?
    var designSystemImportProgress: DesignImportProgress?
    var gitStrip: GitStripSnapshot?
    var browserPane: BrowserPaneState?

    static var empty: WorkspaceProjection {
        WorkspaceProjection(
            filesRevision: 0, folderIndexProgress: nil, designSystemImportProgress: nil, gitStrip: nil, browserPane: nil
        )
    }

    init(
        filesRevision: Int, folderIndexProgress: FolderIndexProgress?, designSystemImportProgress: DesignImportProgress?,
        gitStrip: GitStripSnapshot?, browserPane: BrowserPaneState?
    ) {
        self.filesRevision = filesRevision
        self.folderIndexProgress = folderIndexProgress
        self.designSystemImportProgress = designSystemImportProgress
        self.gitStrip = gitStrip
        self.browserPane = browserPane
    }

    init(_ state: AgentState) {
        self.init(
            filesRevision: state.workspaceFilesRevision, folderIndexProgress: state.folderIndexProgress,
            designSystemImportProgress: state.designSystemImportProgress,
            gitStrip: state.gitStrip, browserPane: state.browserPane
        )
    }
}

/// Which chat and folder the state belongs to. None of it is patchable, so it
/// moves only with a full frame.
struct SessionScope: Equatable {
    var sessionId: String
    /// The project's folder: what the chat belongs to.
    var workspaceRoot: String
    /// Its own copy of the project, when the chat works in one (`AgentState.workingCopyRoot`).
    var workingCopyRoot: String?
    var workingFolder: String?
    var incognito: Bool
    var runtimeInstanceId: String?

    init(_ state: AgentState) {
        sessionId = state.sessionId
        workspaceRoot = state.workspaceRoot
        workingCopyRoot = state.workingCopyRoot
        workingFolder = state.workingFolder
        incognito = state.incognito
        runtimeInstanceId = state.runtimeInstanceId
    }

    /// The folder whose files the chat reads and changes: every file surface beside the chat shows this one.
    var filesRoot: String { workingCopyRoot ?? workspaceRoot }

    /// How a file call names `folder`; nil for a folder that is not this chat's.
    func fileRoot(of folder: String) -> WorkspaceFileRoot? {
        if folder == workingCopyRoot { return .workingCopy }
        return folder == workspaceRoot ? .workspace : nil
    }
}

/// What the shell derives from the transcript and the plan. Computed when one
/// of them changes (`MokunAPIService.currentState` / the `.transcript` group),
/// so a body reads a field instead of scanning every message.
struct TranscriptFacts: Equatable {
    var messageCount = 0
    var hasUserMessage = false
    /// A user or assistant row exists (a chat worth listing / exporting).
    var hasConversation = false
    var hasShellToolRows = false
    /// A sub-agent run record exists (the inspector's Agents tab).
    var hasSubAgentRuns = false
    var runningSubAgentCount = 0
    var sourceCount = 0
    /// Newest user row, epoch milliseconds — the sidebar's recency rule (`transcriptHasNewActivity`).
    var latestUserTurnMillis: TimeInterval?
    var todoCount = 0
    var todoDoneCount = 0
    var planLooksUnsynced = false
    /// The plan's identity (`ComposerPlanVisibility`).
    var planSignature = ""
    /// The newest assistant row already carries its turn rail (`turnPresentation`).
    var lastAssistantHasTurnPresentation = false
    /// Everything the chat-file catalog reads from the state.
    var catalogFingerprint = 0

    init() {}

    private static let shellPrefix = Array("shell_".utf8)

    private static func hasShellPrefix(_ name: String) -> Bool {
        var prefix = name.utf8.makeIterator()
        for expected in shellPrefix {
            guard let byte = prefix.next() else { return false }
            let lowered = (byte >= 65 && byte <= 90) ? byte + 32 : byte
            if lowered != expected { return false }
        }
        return true
    }

    /// One forward pass: each fact reads a message once, with no per-row
    /// allocation. The result equals the separate scans it replaced
    /// (`ChatOverviewSources.collect`, `InspectorTab.transcriptHasShellRows`,
    /// `todoPlanLooksUnsynced`, `ArtifactCatalog.transcriptFingerprint`).
    init(_ state: AgentState) {
        let messages = state.messages
        messageCount = messages.count
        todoCount = state.todos.count
        todoDoneCount = state.todos.filter(\.isCompleted).count
        planSignature = ComposerPlanVisibility.signature(sessionId: state.sessionId, todos: state.todos)
        let needsTodoScan = state.todos.isEmpty
        var fingerprint = ArtifactCatalog.fingerprintHasher(of: state)
        var sourceURLs = Set<String>()
        var newest: TimeInterval?
        var lastAssistant: StoreMessage?
        for message in messages {
            ArtifactCatalog.combine(message, into: &fingerprint)
            if let run = message.subAgentRun {
                hasSubAgentRuns = true
                if run.status == "running" { runningSubAgentCount += 1 }
            }
            if message.isUser {
                hasUserMessage = true
                hasConversation = true
                newest = message.createdAt
            } else if message.isAssistant {
                hasConversation = true
                lastAssistant = message
            } else if message.isTool {
                if let name = message.toolName {
                    if !hasShellToolRows, TranscriptFacts.hasShellPrefix(name) { hasShellToolRows = true }
                    if needsTodoScan, !planLooksUnsynced, message.isError != true,
                       name.caseInsensitiveCompare("update_todo_list") == .orderedSame {
                        planLooksUnsynced = true
                    }
                }
            }
            if message.isTool || message.isAssistant, let citations = message.citations {
                for citation in citations { sourceURLs.insert(citation.url) }
            }
        }
        sourceCount = sourceURLs.count
        if let newest, newest > 0 { latestUserTurnMillis = newest > 1_000_000_000_000 ? newest : newest * 1000 }
        lastAssistantHasTurnPresentation = lastAssistant?.turnPresentation != nil
        catalogFingerprint = fingerprint.finalize()
    }
}


/// What the per-token stream (`AgentStatePatchPlane.Group.streaming`) tells a
/// reader that needs only the edge, published when it moves
/// (`MokunAPIService.streamingEdges`).
struct StreamingEdges: Equatable {
    /// Answer tokens are on screen.
    var hasAnswerText = false

    init() {}

    init(_ state: AgentState) {
        hasAnswerText = hasLiveStreamingAnswerText(state)
    }
}
