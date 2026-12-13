import SwiftUI

/// The main-area page of `ChatDestination.projectHome`: the open project's home, or back to the chat when that
/// project is gone (deleted from here or by another client).
struct ProjectHomeHost: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects

    var body: some View {
        if appState.surfaceMode == .code {
            CodeProjectHomeHost()
        } else if let id = appState.projectHomeId, let project = chatProjects.project(with: id),
           project.design == nil, !project.isSharedChatSpace {
            ProjectHomePage(project: project)
                .id(project.id)
        } else {
            Color.clear.task { appState.showChat() }
        }
    }
}

/// A chat project's home: its name and actions on top, then four tabs — Chats, Files, Knowledge and
/// Settings. Everything edited here saves as it is edited (`ProjectHomeModel`); the tabs show the existing
/// panes of the project, scoped to it.
struct ProjectHomePage: View {
    let project: ChatProject

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(\.projectArtifactsProvider) private var injectedProvider
    @State private var model: ProjectHomeModel
    @State private var chatList = SessionListViewModel(listsAllProjects: true)
    @State private var library = ProjectLibraryStore()
    @State private var memory = MemoryViewModel()
    @State private var knowledge = KnowledgeIndexViewModel()
    @State private var moveModel = ChatSessionMoveModel()
    @State private var deleteCandidate: ChatProject?

    init(project: ChatProject) {
        self.project = project
        _model = State(initialValue: ProjectHomeModel(projectId: project.id))
    }

    private var chats: [SessionSummary] { chatList.tree.sessions(ofProject: project.id) }

    /// The panes speak for this project (`ContentView` binds the open home's root), so the Memory and Index
    /// views read its own data by name, whichever chat the runtime has focused.
    private var scopeIsBound: Bool { apiService.projectDataRoot == project.rootPath }

    private var libraryTrigger: ProjectLibraryStore.Trigger {
        ProjectLibraryStore.Trigger(
            projectId: project.id,
            scope: .project,
            filesRevision: apiService.workspace.filesRevision,
            isConnected: apiService.isConnected
        )
    }

    var body: some View {
        ProjectHomeScaffold(
            kind: .chat,
            label: { $0.label(chatCount: chats.count, fileCount: library.entries.count) },
            header: { header },
            content: { tabContent }
        )
        .modifier(SessionListWiring(viewModel: chatList))
        .chatSessionMoveSheet(model: moveModel, list: chatList)
        .chatProjectDeleteAlert($deleteCandidate)
        .modifier(SessionDeleteAlertHost(viewModel: chatList))
        .task {
            model.attach(
                chatProjects,
                report: { [runtimeManager] in runtimeManager.errorMessage = $0 },
                refreshRuntime: { refreshRuntime() }
            )
            // The runtime folds agent-made manifest edits (instructions, documents) into the records it returns.
            await chatProjects.refresh()
        }
        .task(id: scopeIsBound) {
            guard scopeIsBound else { return }
            memory.loadMemories(apiService: apiService, appState: appState)
            await knowledge.load(apiService: apiService)
        }
        .onChange(of: project) { _, next in model.adopt(next) }
        .onChange(of: chatProjects.allChatProjects, initial: true) { _, projects in chatList.projects = projects }
        .onChange(of: libraryTrigger, initial: true) { _, next in library.update(next, provider: injectedProvider ?? apiService) }
        .onChange(of: appState.projectFilesChatFocus, initial: true) { _, sessionId in
            guard let sessionId else { return }
            library.kind = .kept
            library.sessionFilter = sessionId
            appState.projectFilesChatFocus = nil
        }
        .onChange(of: project.documents) { _, _ in library.reload(quiet: true) }
        .onChange(of: appState.projectHomeTab) { _, _ in model.flushInBackground() }
        .onDisappear {
            model.flushInBackground()
            library.cancelPendingWork()
            memory.cancelPendingWork()
            knowledge.cancelPendingWork()
        }
    }

    // MARK: Header

    private var header: some View {
        ProjectHomeHeader(
            iconId: PhosphorIcons.displayId(for: project),
            colorId: project.color,
            name: project.name,
            actions: {
                HStack(spacing: 8) {
                    Button { newChat() } label: { Label("New chat", systemImage: "plus") }
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .help("New chat in \(project.name)")
                    MokunToolbarMenu(help: "Project actions") {
                        ChatProjectMenuItems(
                            project: project,
                            onNewAutomation: { appState.presentNewAutomation(inProject: project.id) },
                            onTogglePin: { model.togglePinned() },
                            onReveal: { NSWorkspace.shared.activateFileViewerSelecting([project.rootURL]) },
                            onCopyPath: { copyPath() },
                            onArchive: { archive() },
                            onDelete: chatProjects.chatTabProjects.count > 1 ? { deleteCandidate = project } : nil
                        )
                    }
                }
            }
        )
    }

    @ViewBuilder
    private var tabContent: some View {
        switch appState.projectHomeTab {
        case .chats:
            ProjectHomeChatsTab(
                project: project,
                list: chatList,
                moveModel: moveModel,
                glance: ProjectHomeGlance(
                    project: project,
                    instructions: model.instructions,
                    memoryCount: scopeIsBound ? memory.totalCount : nil,
                    indexStatus: scopeIsBound ? knowledge.status : nil,
                    libraryEntries: library.entries
                ),
                onStartChat: { request in
                    await chatList.startSession(
                        apiService: apiService, appState: appState, project: project,
                        firstMessage: request.text, request: request
                    )
                }
            )
        case .changes:
            EmptyView()
        case .files:
            LibraryBrowser(store: library, addsToProject: project.id)
        case .knowledge:
            ProjectHomeKnowledgeTab(
                project: project,
                model: model,
                memory: memory,
                knowledge: knowledge,
                library: library,
                scopeIsBound: scopeIsBound
            )
        case .settings:
            ProjectHomeSettingsTab(
                project: project,
                model: model,
                knowledge: knowledge,
                scopeIsBound: scopeIsBound,
                canDelete: chatProjects.chatTabProjects.count > 1,
                onArchive: { archive() },
                onDelete: { deleteCandidate = project }
            )
        }
    }

    // MARK: Actions

    private func newChat() {
        chatList.createSession(apiService: apiService, appState: appState, project: project)
    }

    private func archive() {
        Task {
            await ModeSwitchCoordinator.archiveChatProject(
                project, openChatProjectId: nil, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects
            )
        }
    }

    private func copyPath() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(project.rootPath, forType: .string)
    }

    /// A live chat of this project picks up a change made here.
    private func refreshRuntime() {
        guard runtimeManager.state == .running else { return }
        Task {
            _ = try? await apiService.refreshWorkspaceSummary(workspaceRoot: project.rootPath)
            _ = try? await apiService.getState()
        }
    }
}
