import Foundation
import Observation
import SwiftUI

/// Owns session-sidebar loading and open/create/rename/
/// archive/pin/delete flights so `SessionListView` stays presentation-only.
@MainActor
@Observable
final class SessionListViewModel {
    var sessions: [SessionSummary] = []
    var isLoading = false
    var loadError: String?
    var renamingId: String?
    var renameText = ""
    var deleteCandidate: SessionSummary?
    var showDeleteAlert = false
    var showWorktreePrompt = false
    var worktreeBranchDraft = ""
    /// "Discard worktree" on a sidebar row (confirms + the runtime request).
    let worktreeDiscard = SessionWorktreeDiscardModel()
    /// The sidebar's rows in the runtime's order.
    var rows: [SessionSummary] = []
    /// Archived chats of the served workspace (Chat tree: of every project), from the list already loaded.
    var archivedCount = 0
    /// The Chat tab lists the chats of every chat project, the Code tab those of every code workspace, each as a
    /// tree; the Design tab's chats list the focused workspace's.
    let listsAllProjects: Bool
    /// What the tree lists: chat projects (Chat) or code workspaces (Code). Meaningful with `listsAllProjects`.
    let treeKind: ProjectKind
    /// The chat tab's projects, as the tree's rows and attention need them (set by the view from the store).
    var projects: [ChatProject] = []
    var tree = ChatProjectTree()
    /// The Code tab's known workspaces (set by the view from `RecentProjectsStore` and the loaded list) and its tree.
    var codeWorkspaces: [CodeWorkspace] = []
    var codeTree = CodeWorkspaceTree()

    private var loadTask: Task<Void, Never>?
    private var loadDebounceTask: Task<Void, Never>?

    init(listsAllProjects: Bool = false, treeKind: ProjectKind = .chat) {
        self.listsAllProjects = listsAllProjects
        self.treeKind = treeKind
    }

    /// Cancels in-flight list work — call on disappear or before tearing down.
    func cancelPendingWork() {
        loadTask?.cancel()
        loadDebounceTask?.cancel()
        loadTask = nil
        loadDebounceTask = nil
    }

    func catalogInputs(apiService: MokunAPIService) -> SessionListCatalog.Inputs {
        let facts = apiService.transcriptFacts
        let live = apiService.chromeState
        return SessionListCatalog.Inputs(
            workspaceRoot: apiService.scope?.workspaceRoot ?? "",
            liveSessionId: apiService.scope?.sessionId ?? "",
            liveLatestUserTurnMillis: facts.latestUserTurnMillis,
            liveHasRealContent: facts.hasConversation || live?.generating == true || live?.isLoading == true
        )
    }

    func recomputeRows(apiService: MokunAPIService) {
        guard !listsAllProjects else { return recomputeTree(apiService: apiService) }
        SessionTiming.mark("list.recompute") {
            let inputs = catalogInputs(apiService: apiService)
            let next = SessionListCatalog.rows(sessions, inputs: inputs)
            if next != rows { rows = next }
            let archived = SessionListCatalog.archivedCount(sessions, inputs: inputs)
            if archived != archivedCount { archivedCount = archived }
        }
    }

    // MARK: - Load

    /// Cancel any in-flight listSessions request and start a fresh one after a
    /// short debounce (startup burst coalescing).
    func scheduleLoadSessions(apiService: MokunAPIService, force: Bool = false) {
        loadDebounceTask?.cancel()
        loadDebounceTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(160))
            guard !Task.isCancelled else { return }
            guard let self else { return }
            self.loadTask?.cancel()
            self.loadTask = Task { [weak self] in
                await self?.loadSessions(apiService: apiService, force: force)
            }
        }
    }

    /// The list's cache key: the focused workspace's folder, or the one key of the Chat tree's all-projects list.
    private func cacheScope(_ apiService: MokunAPIService) -> String? {
        listsAllProjects ? MokunAPIService.allProjectsSessionsScope : apiService.scope?.workspaceRoot
    }

    func loadSessions(apiService: MokunAPIService, force: Bool = false) async {
        let scope = cacheScope(apiService)
        if !force,
           let cached = apiService.cachedSessions,
           apiService.sessionsCacheIsFresh(workspaceRoot: scope) {
            withAnimation(MokunMotion.standard) {
                sessions = cached
                loadError = nil
                isLoading = false
            }
            return
        }
        let showSkeleton = sessions.isEmpty && apiService.cachedSessions == nil
        if showSkeleton { isLoading = true }
        do {
            let loaded = try await SessionTiming.markAsync("list.rpc") {
                try await apiService.loadSessionsCached(force: force, workspaceRoot: scope, allProjects: listsAllProjects)
            }
            guard !Task.isCancelled else { return }
            guard cacheScope(apiService) == scope else { return }
            withAnimation(MokunMotion.standard) {
                sessions = loaded
                loadError = nil
                isLoading = false
            }
        } catch {
            guard !Task.isCancelled else { return }
            guard cacheScope(apiService) == scope else { return }
            withAnimation {
                loadError = error.localizedDescription
                isLoading = false
            }
        }
    }

    /// Show a newly focused chat before the persisted catalog catches up. The
    /// next runtime listing replaces this row with its authoritative metadata.
    func insertProvisionalSession(id: String, workspaceRoot: String?) {
        guard !id.isEmpty else { return }
        let root = workspaceRoot?.trimmingCharacters(in: .whitespacesAndNewlines)
        let provisional = SessionSummary(
            id: id,
            title: nil,
            updatedAt: SessionSummary.nowMillis,
            messageCount: nil,
            projectName: root.flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0).lastPathComponent },
            workspaceRoot: root?.isEmpty == false ? root : nil
        )
        sessions.removeAll { $0.id == id }
        let insertionIndex = sessions.firstIndex { !$0.isPinned } ?? sessions.endIndex
        sessions.insert(provisional, at: insertionIndex)
    }

    func handleConnectionChange(apiService: MokunAPIService, connected: Bool) {
        if connected {
            scheduleLoadSessions(apiService: apiService, force: true)
        }
    }

    func handleWorkspaceRootChange(apiService: MokunAPIService) {
        sessions = []
        loadError = nil
        apiService.invalidateSessionsCache()
        if apiService.isConnected {
            scheduleLoadSessions(apiService: apiService, force: true)
        }
    }

    // MARK: - Actions

    /// `worktreeBranch` non-nil starts the chat in its own git worktree (code mode). `project` (chat tab) starts it
    /// in that chat project, the shared space included; without it the chat starts where the open one is.
    /// Where a new chat starts: the project whose own entry asked for it, else — in the Chat tab — the shared
    /// space, whichever project's chat or home is open. Code starts in the open workspace (nil).
    static func newChatProjectId(project: ChatProject?, mode: MokunSurfaceMode) -> String? {
        project?.id ?? (mode == .chat ? ChatProject.sharedChatId : nil)
    }

    func createSession(
        apiService: MokunAPIService,
        appState: MokunAppState,
        worktreeBranch: String? = nil,
        project: ChatProject? = nil,
        firstMessage: String? = nil
    ) {
        Task {
            await startSession(
                apiService: apiService, appState: appState, worktreeBranch: worktreeBranch, project: project,
                firstMessage: firstMessage
            )
        }
    }

    /// The body of `createSession`, awaitable: true once the chat exists and is open. A first message that
    /// cannot be sent lands in the new chat's composer instead of being lost.
    @discardableResult
    func startSession(
        apiService: MokunAPIService,
        appState: MokunAppState,
        worktreeBranch: String? = nil,
        project: ChatProject? = nil,
        firstMessage: String? = nil,
        request: ComposerStartRequest? = nil
    ) async -> Bool {
        do {
            let result = try await apiService.createSession(
                worktreeBranch: worktreeBranch,
                chatProjectId: Self.newChatProjectId(project: project, mode: appState.surfaceMode)
            )
            insertProvisionalSession(
                id: result.sessionId,
                workspaceRoot: project?.rootPath ?? (appState.surfaceMode == .chat ? nil : apiService.scope?.workspaceRoot)
            )
            if let error = result.worktreeError {
                appState.showToast(String(localized: "Chat created without a worktree — \(error)"), isError: true)
            } else if let branch = result.gitBranch, worktreeBranch != nil {
                appState.showToast(String(localized: "Working on branch \(branch) in its own worktree"), isError: false)
            }
            let text = (request?.text ?? firstMessage)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            if let request { await Self.applyPicks(request, to: result.sessionId, apiService: apiService, appState: appState) }
            let uploaded = await Self.upload(request?.attachments ?? [], into: result.sessionId, apiService: apiService, appState: appState)
            if !text.isEmpty || !uploaded.isEmpty {
                let outcome: Result<MokunAPIService.SendMessageResult, Error>
                do {
                    outcome = .success(try await apiService.sendMessage(
                        text, attachments: uploaded.map(\.id), commandHint: request?.commandHint, sessionId: result.sessionId
                    ))
                } catch {
                    outcome = .failure(error)
                }
                Self.settleFirstSend(outcome, chat: result.sessionId, text: text, uploaded: uploaded, appState: appState)
            }
            appState.navigationGuard.run {
                appState.dismissModal()
                appState.showChat()
                appState.selectedSessionId = result.sessionId
            }
            Self.focusComposer()
            return true
        } catch {
            appState.showToast(String(localized: "Could not create chat — \(error.localizedDescription)"), isError: true)
            return false
        }
    }

    /// A refused first message goes back to its chat's composer. With no answer the runtime may have taken it,
    /// so nothing comes back that could be sent a second time.
    static func settleFirstSend(
        _ outcome: Result<MokunAPIService.SendMessageResult, Error>, chat: String, text: String,
        uploaded: [StoreAttachment], appState: MokunAppState, inbox: ComposerUnsentInbox = .shared
    ) {
        var missing: [String] = []
        switch outcome {
        case .success(let sent):
            guard !sent.success else { return }
            missing = sent.missing
        case .failure(let error):
            if ChatSendFailure.classify(error) == .outcomeUnknown {
                appState.showToast(String(localized: "No answer from the runtime. The message may still arrive; check the chat before sending it again."), isError: true)
                return
            }
        }
        appState.showToast(String(localized: "Could not send the message"), isError: true)
        inbox.leave(for: chat, text: text, uploaded: uploaded, missingIds: missing)
    }

    /// Keyboard focus goes to the new chat's composer; asked again one turn later, because a closing
    /// sheet hands focus back to its trigger after the first ask.
    private static func focusComposer() {
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        Task { @MainActor in
            await Task.yield()
            NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        }
    }

    /// The composer's model and thinking picks, applied to the new chat after it is focused (the runtime's
    /// `setModel` acts on the focused chat) and before its first message goes.
    private static func applyPicks(
        _ request: ComposerStartRequest, to sessionId: String, apiService: MokunAPIService, appState: MokunAppState
    ) async {
        guard request.model != nil || request.thinkingMode != nil else { return }
        do {
            _ = try await apiService.switchSession(id: sessionId)
            if let pick = request.model { _ = try await apiService.setModel(pick.model, provider: pick.provider) }
            if let mode = request.thinkingMode {
                _ = try await apiService.setChatThinkingMode(mode)
            }
        } catch {
            appState.showToast(String(localized: "Could not apply the model choice — \(error.localizedDescription)"), isError: true)
        }
    }

    /// The composer's staged files, uploaded into the new chat in chip order; one the runtime refuses is
    /// named and left out. The app's temp files behind pastes go once uploaded.
    private static func upload(
        _ staged: [ComposerStagedAttachment], into sessionId: String, apiService: MokunAPIService, appState: MokunAppState
    ) async -> [StoreAttachment] {
        var uploaded: [StoreAttachment] = []
        for file in staged {
            defer { file.ownedTemporaryFile.map(ChatAttachmentSupport.removeOwnedTemporaryFile) }
            let failure: String
            do {
                switch try await apiService.attach(path: file.path, filename: file.label, sessionId: sessionId) {
                case .attached(let summary):
                    uploaded.append(summary)
                    continue
                case .rejected(_, let reason):
                    failure = reason
                }
            } catch {
                failure = error.localizedDescription
            }
            appState.showToast(String(localized: "Could not attach “\(file.label)”: \(failure)"), isError: true)
        }
        return uploaded
    }

    /// Selecting a chat focuses it on the runtime — at any time. Focus never
    /// cancels: a chat that is still generating keeps running in the background
    /// and its row shows that through `sessionActivity`.
    func openSession(id: String, apiService: MokunAPIService, appState: MokunAppState) {
        Self.focusSession(id: id, apiService: apiService, appState: appState)
    }

    /// "Make an automation from this chat": the Agents page opens a new agent pre-filled
    /// from the chat's true first message and tool calls (the runtime reads the whole
    /// transcript, not the loaded page) and its title.
    func makeAgent(from session: SessionSummary, apiService: MokunAPIService, appState: MokunAppState) {
        Task {
            do {
                let runtimeSeed = try await apiService.chatAgentSeed(sessionId: session.id)
                guard let seed = AgentFromChat.seed(runtimeSeed, chatTitle: session.title) else {
                    appState.showToast(String(localized: "This chat has no message to make an automation from."), isError: true)
                    return
                }
                appState.openAgents(.new(seed))
            } catch {
                appState.showToast(String(localized: "Could not read the chat — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    /// The one "show this chat" path (sidebar rows, search hits, the Library page's Go to Chat).
    static func focusSession(id: String, apiService: MokunAPIService, appState: MokunAppState) {
        appState.navigationGuard.run { switchToSession(id: id, apiService: apiService, appState: appState) }
    }

    private static func switchToSession(id: String, apiService: MokunAPIService, appState: MokunAppState) {
        let focusedId = apiService.currentState?.sessionId
        appState.selectedSessionId = id
        appState.dismissModal()
        appState.showChat()
        guard id != focusedId else { return }
        Task {
            var failure: String?
            do {
                if !(try await apiService.switchSession(id: id)) { failure = String(localized: "the runtime refused") }
            } catch {
                failure = error.localizedDescription
            }
            guard let failure else { return }
            appState.showToast(String(localized: "Could not open chat — \(failure)"), isError: true)
            if appState.selectedSessionId == id {
                appState.selectedSessionId = apiService.currentState?.sessionId
            }
        }
    }

    func startRename(_ session: SessionSummary) {
        renameText = session.title ?? ""
        renamingId = session.id
    }

    func commitRename(_ session: SessionSummary, apiService: MokunAPIService, appState: MokunAppState) {
        let newTitle = renameText.trimmingCharacters(in: .whitespacesAndNewlines)
        renamingId = nil
        guard !newTitle.isEmpty else { return }
        Task {
            do {
                let success = try await apiService.renameSession(id: session.id, title: newTitle)
                if success {
                    if let index = sessions.firstIndex(where: { $0.id == session.id }) {
                        sessions[index] = sessions[index].renamed(newTitle)
                    }
                    scheduleLoadSessions(apiService: apiService, force: true)
                } else {
                    appState.showToast(
                        String(localized: "Could not rename chat — save a message in this chat first, then try again."),
                        isError: true
                    )
                }
            } catch {
                appState.showToast(String(localized: "Could not rename chat — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    /// Archive is reversible in place: no confirm, an Undo on the toast (P8).
    /// A running chat keeps running; it only leaves the main list.
    func setArchived(
        _ session: SessionSummary,
        archived: Bool,
        apiService: MokunAPIService,
        appState: MokunAppState,
        offerUndo: Bool = true
    ) {
        applyFiling(session, archived: archived, apiService: apiService, appState: appState) { [weak self] in
            guard offerUndo, let self else { return }
            appState.showToast(
                archived
                    ? String(localized: "\u{201C}\(SessionListCatalog.displayTitle(for: session))\u{201D} archived")
                    : String(localized: "Chat restored"),
                isError: false,
                actionTitle: String(localized: "Undo")
            ) { [weak self] in
                self?.setArchived(
                    session,
                    archived: !archived,
                    apiService: apiService,
                    appState: appState,
                    offerUndo: false
                )
            }
        }
    }

    func setPinned(_ session: SessionSummary, pinned: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        applyFiling(session, pinned: pinned, apiService: apiService, appState: appState) {}
    }

    /// Optimistic filing, rolled back on failure; the runtime's list refresh
    /// (sessionListUpdated) then supplies the authoritative row and order.
    private func applyFiling(
        _ session: SessionSummary,
        archived: Bool? = nil,
        pinned: Bool? = nil,
        apiService: MokunAPIService,
        appState: MokunAppState,
        onSuccess: @escaping @MainActor () -> Void
    ) {
        let previousRow = sessions.first { $0.id == session.id }
        if let index = sessions.firstIndex(where: { $0.id == session.id }) {
            sessions[index] = sessions[index].filed(archived: archived, pinned: pinned)
        }
        Task {
            var failure: String?
            do {
                let ok: Bool
                if let archived {
                    ok = try await apiService.setSessionArchived(id: session.id, archived: archived)
                } else {
                    ok = try await apiService.setSessionPinned(id: session.id, pinned: pinned ?? false)
                }
                if !ok { failure = String(localized: "save a message in this chat first") }
            } catch {
                failure = error.localizedDescription
            }
            if let failure {
                if let previousRow, let index = sessions.firstIndex(where: { $0.id == session.id }) {
                    sessions[index] = previousRow
                }
                appState.showToast(String(localized: "Could not update chat — \(failure)"), isError: true)
            } else {
                onSuccess()
                scheduleLoadSessions(apiService: apiService, force: true)
            }
        }
    }

    func confirmDelete(_ session: SessionSummary) {
        deleteCandidate = session
        showDeleteAlert = true
    }

    func performDelete(_ session: SessionSummary, apiService: MokunAPIService, appState: MokunAppState) {
        if appState.selectedSessionId == session.id {
            appState.selectedSessionId = nil
        }
        let removedIndex = sessions.firstIndex { $0.id == session.id }
        let removedRow = removedIndex.map { sessions[$0] }
        sessions.removeAll { $0.id == session.id }
        Task {
            do {
                _ = try await apiService.deleteSession(id: session.id)
            } catch {
                if let removedRow, let removedIndex, !sessions.contains(where: { $0.id == removedRow.id }) {
                    sessions.insert(removedRow, at: min(removedIndex, sessions.count))
                }
                appState.showToast(String(localized: "Could not delete chat — \(error.localizedDescription)"), isError: true)
            }
        }
    }

    // MARK: - Pure helpers (testable)

    /// Debounce delay used by `scheduleLoadSessions` — exposed for tests.
    static let loadDebounceMilliseconds: UInt64 = 160
}
