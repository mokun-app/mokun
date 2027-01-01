import SwiftUI

/// The Chat tab's list: "Projects" — each chat project a fold with its chats, its name opening its home, through
/// the one `ProjectTreeList` — and "Chats", the chats that belong to no project. The tree comes from
/// `SessionListViewModel.tree`; this view folds, drops and asks, and the runtime decides.
struct ChatProjectTreeContent<Row: View>: View {
    let viewModel: SessionListViewModel
    let isChatPageOpen: Bool
    /// The list's own "New chat" (⌘N): the "+" of the Chats header starts the same one.
    let onNewChat: () -> Void
    /// One chat row (status, rename, menus); the closure starts "Move to project…" for that chat.
    @ViewBuilder let row: (SessionSummary, @escaping () -> Void) -> Row

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var disclosure = ProjectTreeDisclosure()
    @State private var moveModel = ChatSessionMoveModel()
    /// A chat row held over a project (its id) or over the Chats section (`Self.chatsDropId`).
    @State private var chatDrag = PointerDragModel<String, String>()
    @State private var deleteCandidate: ChatProject?
    @State private var reorder = ProjectReorderModel()

    private static var chatsDropId: String { "chats" }

    private var tree: ChatProjectTree { viewModel.tree }
    private var openSessionId: String? { isChatPageOpen ? nil : appState.selectedSessionId }
    private var openProjectId: String? { tree.projectId(containing: appState.selectedSessionId) }
    private var sharedSpace: ChatProject? { chatProjects.project(with: ChatProject.sharedChatId) }
    private var openHomeId: String? { appState.visibleProjectHomeId(designTab: false) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ProjectTreeSectionHeader(
                title: String(localized: "Projects"), addHelp: "New project",
                // An empty list offers it in its own row.
                onAdd: tree.projects.isEmpty ? nil : { appState.presentNewProject() }
            )
            if tree.projects.isEmpty {
                SidebarQuietActionRow(title: String(localized: "New project"), showsPlus: true) { appState.presentNewProject() }
                    .padding(.horizontal, SidebarMetrics.treeInset)
            }
            ProjectTreeList(
                tree: tree,
                disclosure: disclosure,
                openSessionId: appState.selectedSessionId,
                openProjectId: openProjectId,
                openHomeId: openHomeId,
                dropTargetId: chatDrag.target,
                attention: { node in
                    ProjectAttention.make(
                        sessions: node.sessions,
                        activity: apiService.sessionActivity,
                        unseen: apiService.unseenCompletions,
                        openSessionId: openSessionId
                    )
                },
                onOpen: { openHome($0) },
                onNewChat: { newChat(in: $0) },
                wrapBlock: { node, block in AnyView(block.pointerDragTarget(node.id, model: chatDrag)) },
                reorder: reorder,
                onReorder: { reorderProjects($0) },
                menu: { node, moves in projectMenu(node, moves) },
                chatRow: { chatRow($0) }
            )
            // No chat outside a project: no title over nothing — except while a chat is held, which can drop here.
            if !tree.shared.isEmpty || chatDrag.held != nil { chatsSection }
        }
        .padding(.bottom, 14)
        .onChange(of: openProjectId, initial: true) { _, id in
            // The open chat's project is never folded away behind it, and the Chat tab's project follows it.
            if let id, id != ChatProject.sharedChatId { disclosure.setExpanded(id, true) }
            viewModel.followOpenChat(inProject: id, chatProjects: chatProjects, runtimeManager: runtimeManager)
        }
        .chatSessionMoveSheet(model: moveModel, list: viewModel) { disclosure.setExpanded($0, true) }
        .chatProjectDeleteAlert($deleteCandidate)
    }

    // MARK: Projects

    @ViewBuilder
    private func projectMenu(_ node: ProjectTreeNode, _ moves: ProjectMoveActions) -> some View {
        if let project = chatProjects.project(with: node.id) {
            ChatProjectMenuItems(
                project: project,
                moves: moves,
                onNewChat: { newChat(in: project) },
                onSettings: { openHome(node, tab: .settings) },
                onNewAutomation: { appState.presentNewAutomation(inProject: project.id) },
                onTogglePin: {
                    runtimeManager.runReporting(String(localized: "Could not pin the project")) {
                        try await chatProjects.togglePinned(project)
                    }
                },
                onReveal: { NSWorkspace.shared.activateFileViewerSelecting([project.rootURL]) },
                onCopyPath: {
                    NSPasteboard.general.clearContents()
                    NSPasteboard.general.setString(project.rootPath, forType: .string)
                },
                onArchive: { archive(project) },
                onDelete: chatProjects.chatTabProjects.count > 1 ? { deleteCandidate = project } : nil
            )
        }
    }

    /// A project row was dropped or moved: the runtime stores the order, the list already shows it, a refusal puts it back.
    private func reorderProjects(_ ids: [String]) {
        runtimeManager.runReporting(String(localized: "Could not move the project")) {
            try await chatProjects.reorderProjects(ids: ids)
        }
    }

    private func archive(_ project: ChatProject) {
        let openChatProjectId = tree.projectId(containing: appState.selectedSessionId)
        Task {
            await ModeSwitchCoordinator.archiveChatProject(
                project, openChatProjectId: openChatProjectId, appState: appState, runtimeManager: runtimeManager,
                chatProjects: chatProjects
            )
        }
    }

    private func chatRow(_ session: SessionSummary) -> some View {
        row(session) { beginMove(session) }
            .pointerDragSource(
                session.id, model: chatDrag,
                // A name being edited selects its text with the pointer.
                isEnabled: viewModel.renamingId != session.id,
                accepts: { moveTarget(of: session, at: $0) != nil },
                onDrop: { drop(session, at: $0) }
            )
    }

    // MARK: Chats

    private var chatsSection: some View {
        VStack(alignment: .leading, spacing: 0) {
            ProjectTreeSectionHeader(
                title: String(localized: "Chats"),
                addHelp: "New chat",
                isDropTarget: chatDrag.target == Self.chatsDropId,
                onAdd: onNewChat
            )
            LazyVStack(spacing: 2) {
                ForEach(tree.sharedItems) { item in
                    ProjectTreeChatItem(item: item, disclosure: disclosure, openSessionId: appState.selectedSessionId, row: chatRow)
                }
            }
            .padding(.horizontal, SidebarMetrics.treeInset)
            .environment(\.sidebarRowLead, SidebarMetrics.leadA)
        }
        .pointerDragTarget(Self.chatsDropId, model: chatDrag)
    }

    // MARK: Actions

    private func openHome(_ node: ProjectTreeNode, tab: ProjectHomeTab = .chats) {
        guard let project = chatProjects.project(with: node.id) else { return }
        ProjectHomeNavigation.open(project, tab: tab, appState: appState)
    }

    private func newChat(in node: ProjectTreeNode) {
        guard let project = chatProjects.project(with: node.id) else { return }
        newChat(in: project)
    }

    private func newChat(in project: ChatProject) {
        viewModel.createSession(apiService: apiService, appState: appState, project: project)
    }

    private var moveContext: ChatSessionMoveModel.Context {
        ChatSessionMoveModel.Context(list: viewModel, apiService: apiService, appState: appState, chatProjects: chatProjects)
    }

    private func beginMove(_ session: SessionSummary) {
        guard let source = tree.projectId(containing: session.id) else { return }
        moveModel.begin(session, sourceProjectId: source)
    }

    /// The project a chat held over `targetId` would move into; nil for its own project or an unknown one.
    private func moveTarget(of session: SessionSummary, at targetId: String) -> (source: String, project: ChatProject)? {
        let project = targetId == Self.chatsDropId ? sharedSpace : chatProjects.project(with: targetId)
        guard let project, let source = tree.projectId(containing: session.id), source != project.id else { return nil }
        return (source, project)
    }

    /// A chat row dropped on a project's block or the Chats section moves at once.
    private func drop(_ session: SessionSummary, at targetId: String) {
        guard let move = moveTarget(of: session, at: targetId) else { return }
        Task {
            if await moveModel.drop(session, from: move.source, onto: move.project, moveContext) {
                disclosure.setExpanded(move.project.id, true)
            }
        }
    }
}
