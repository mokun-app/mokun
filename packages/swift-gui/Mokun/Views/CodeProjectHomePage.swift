import SwiftUI

/// The main-area page of a code workspace's home (`ChatDestination.projectHome` in the Code tab); the workspace
/// is named by its folder path (`MokunAppState.projectHomeId`). Back to the chat when none is named.
struct CodeProjectHomeHost: View {
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        if let root = appState.projectHomeId {
            CodeProjectHomePage(root: root)
                .id(root)
        } else {
            Color.clear.task { appState.showChat() }
        }
    }
}

/// A code workspace's home in the same frame as a chat project's: Chats, Changes, Knowledge and Settings, each
/// reusing the existing pane. The panes act on the attached runtime; a workspace without one says so and offers
/// "Start" instead of empty lists or a silent write to another workspace.
struct CodeProjectHomePage: View {
    let root: String

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recents
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @State private var chatList = SessionListViewModel(listsAllProjects: true, treeKind: .code)
    @State private var codeModel = CodeWorkspaceModel()
    @State private var memory = MemoryViewModel()
    @State private var knowledge = KnowledgeIndexViewModel()
    @State private var keptCopies = KeptWorktreesModel()

    private var name: String { URL(fileURLWithPath: root).lastPathComponent }
    private var actions: CodeWorkspaceActions {
        CodeWorkspaceActions(
            apiService: apiService, appState: appState, runtimeManager: runtimeManager, recents: recents, model: codeModel
        )
    }
    private var scope: CodeHomeScope {
        CodeHomeScope.make(
            root: root, activeRoot: actions.activeRoot, isConnected: apiService.isConnected,
            pooledRoots: runtimeManager.pooledCodeRoots
        )
    }
    private var chats: [SessionSummary] { chatList.codeTree.sessions(ofProject: root) }
    private var state: CodeWorkspaceState { actions.state(ofRoot: root) }
    private var instructionFile: String? { WorkspaceInstructionFile.presentName(at: root) }

    var body: some View {
        ProjectHomeScaffold(
            kind: .code,
            label: { tab in tab == .chats ? tab.countedLabel(chats.count) : tab.title },
            header: { header },
            content: { tabContent }
        )
        .modifier(SessionListWiring(viewModel: chatList))
        .modifier(SessionDeleteAlertHost(viewModel: chatList))
        .modifier(SessionWorktreeDiscardDialogs(model: chatList.worktreeDiscard) {
            chatList.scheduleLoadSessions(apiService: apiService, force: true)
        })
        .task(id: scope) {
            guard scope == .attached else { return keptCopies.clear() }
            memory.loadMemories(apiService: apiService, appState: appState)
            await knowledge.load(apiService: apiService)
            await keptCopies.load(port: apiService, root: root, otherRoots: recents.projects.map(\.path))
        }
        .onChange(of: recents.pinned, initial: true) { _, pinned in
            chatList.codeWorkspaces = [CodeWorkspace(id: root, name: name, lastOpened: nil, isPinned: pinned.contains(root))]
        }
        .onChange(of: runtimeManager.pool.keys.sorted(), initial: true) { _, _ in codeModel.refreshBusy(runtimeManager: runtimeManager) }
        .onDisappear {
            memory.cancelPendingWork()
            knowledge.cancelPendingWork()
            codeModel.cancelPendingWork()
        }
    }

    // MARK: Header

    private var header: some View {
        ProjectHomeHeader(
            iconId: PhosphorIcons.defaultId,
            colorId: CodeWorkspaceTree.displayColorId(forName: name),
            name: name,
            subtitle: { subtitle },
            actions: {
                HStack(spacing: 8) {
                    MokunChip(tone: chipTone, size: .compact) { Text(state.title) }
                    Button { actions.newChat(inRoot: root, list: chatList) } label: { Label("New chat", systemImage: "plus") }
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .help("New chat in \(name)")
                    MokunToolbarMenu(help: "Project actions") { menu }
                }
            }
        )
    }

    private var subtitle: some View {
        let path = KnowledgeIndexPresentation.abbreviate(root, home: NSHomeDirectory())
        // While the open chat works in a worktree, the strip names that worktree's branch.
        let inProjectFolder = scope == .attached && apiService.scope?.workingCopyRoot == nil
        let branch = inProjectFolder ? apiService.workspace.gitStrip?.branch : nil
        return Text(branch.map { "\(path) · \($0)" } ?? path)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkSecondary)
            .lineLimit(1)
            .truncationMode(.middle)
    }

    private var chipTone: MokunChipTone {
        switch state {
        case .asleep: return .neutral
        case .ready: return .success
        case .working: return .accent
        }
    }

    private var menu: some View {
        CodeWorkspaceMenuItems(
            name: name,
            isPinned: recents.pinned.contains(root),
            onTogglePin: { actions.togglePinned(root: root) },
            onReveal: { actions.reveal(root: root) },
            onCopyPath: { actions.copyPath(root: root) },
            sleepVerdict: actions.sleepVerdict(ofRoot: root),
            onSleep: { actions.sleep(root: root) },
            onForget: { actions.forget(root: root) },
            onOpenInDesign: designStore != nil && scope == .attached ? {
                designStore?.openInDesignRequest = OpenInDesignRequest(name: name, source: .workspace(seedPage: nil))
            } : nil
        )
    }

    // MARK: Tabs

    @ViewBuilder
    private var tabContent: some View {
        switch appState.projectHomeTab {
        case .chats, .files:
            CodeHomeChatsTab(
                root: root,
                name: name,
                chats: chats,
                list: chatList,
                glance: CodeProjectHomeGlance.make(
                    instructionFile: instructionFile,
                    memoryCount: scope == .attached ? memory.totalCount : nil,
                    status: scope == .attached ? knowledge.status : nil
                ),
                actions: actions,
                keptCopies: keptCopies
            )
        case .changes:
            if scope == .attached {
                WorkspaceChangesHomeTab(workspaceRoot: root)
                    .frame(maxWidth: .infinity, minHeight: 320, alignment: .topLeading)
                    .homeCard()
            } else {
                CodeWorkspaceStartNotice(name: name, scope: scope) { Task { await actions.attach(root) } }
            }
        case .knowledge:
            CodeHomeKnowledgeTab(root: root, name: name, scope: scope, memory: memory, knowledge: knowledge, actions: actions)
        case .settings:
            CodeHomeSettingsTab(root: root, name: name, scope: scope, knowledge: knowledge, actions: actions)
        }
    }
}

/// What a pane of a workspace without an attached runtime shows in its place.
struct CodeWorkspaceStartNotice: View {
    let name: String
    let scope: CodeHomeScope
    let onStart: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            if scope == .asleep {
                Text("Start it to see and change what belongs to this project.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .multilineTextAlignment(.center)
                Button("Start", action: onStart).buttonStyle(MokunPrimaryButtonStyle())
            } else {
                MokunSpinner()
                Text("Opening \(name)…")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 160)
        .homeCard()
    }
}
