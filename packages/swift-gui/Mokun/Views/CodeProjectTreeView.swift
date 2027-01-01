import SwiftUI

/// The actions of a code workspace, shared by the Code sidebar's rows and the workspace home's header; a nil
/// closure hides its item.
struct CodeWorkspaceMenuItems: View {
    let name: String
    var moves = ProjectMoveActions.none
    var onNewChat: (() -> Void)?
    var onSettings: (() -> Void)?
    let isPinned: Bool
    let onTogglePin: () -> Void
    let onReveal: () -> Void
    let onCopyPath: () -> Void
    let sleepVerdict: CodeSleepVerdict
    let onSleep: () -> Void
    var onForget: (() -> Void)?
    /// Nil hides the item: only the attached workspace can be opened as a design, and only with a Design tab.
    var onOpenInDesign: (() -> Void)?

    var body: some View {
        if let onNewChat {
            Button(action: onNewChat) { Label("New chat in \(name)", systemImage: "plus") }
        }
        if let onSettings {
            Button(action: onSettings) { Label("Project Settings…", systemImage: "gearshape") }
        }
        Button(action: onTogglePin) {
            Label(
                isPinned ? String(localized: "Unpin") : String(localized: "Pin to top"),
                systemImage: isPinned ? "pin.slash" : "pin"
            )
        }
        ProjectMoveMenuItems(moves: moves)
        if let onOpenInDesign {
            Button(action: onOpenInDesign) { Label(MokunAction.designOpen.text(), systemImage: MokunAction.designOpen.symbol) }
        }
        Button(action: onReveal) { Label("Reveal in Finder", systemImage: "folder") }
        Button(action: onCopyPath) { Label("Copy path", systemImage: "doc.on.doc") }
        Button(action: onSleep) { Label("Put to sleep", systemImage: "moon.zzz") }
            .disabled(sleepVerdict != .allowed)
            .help(sleepVerdict.disabledReason ?? "")
        if let onForget {
            Button(role: .destructive, action: onForget) { Label("Remove from list", systemImage: "minus.circle") }
        }
    }
}

/// The Code tab's list: "Projects" — each known workspace a fold with its chats, its name opening its home,
/// through the one `ProjectTreeList`. The tree comes from `SessionListViewModel.codeTree`; this view folds and
/// asks, `CodeWorkspaceActions` routes, and the runtimes decide.
struct CodeProjectTreeContent<Row: View>: View {
    let viewModel: SessionListViewModel
    let isPageOpen: Bool
    /// One chat row with its runtime-owned activity (attached runtime first, else the probed one); the closure opens that chat (any workspace's).
    @ViewBuilder let row: (SessionSummary, SessionActivity?, @escaping () -> Void) -> Row

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recents
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @State private var disclosure = ProjectTreeDisclosure(kind: .code)
    @State private var model = CodeWorkspaceModel()
    @State private var reorder = ProjectReorderModel()

    private var tree: CodeWorkspaceTree { viewModel.codeTree }
    private var actions: CodeWorkspaceActions {
        CodeWorkspaceActions(
            apiService: apiService, appState: appState, runtimeManager: runtimeManager, recents: recents, model: model
        )
    }
    private var activeRoot: String? { actions.activeRoot.map(SessionListCatalog.standardizedRoot) }
    private var openSessionId: String? { isPageOpen ? nil : appState.selectedSessionId }
    private var openHomeId: String? { appState.visibleProjectHomeId(designTab: false) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ProjectTreeSectionHeader(
                title: String(localized: "Projects"), addHelp: "Open folder…",
                // An empty list offers it in its own row.
                onAdd: tree.projects.isEmpty ? nil : { actions.openFolder() }
            )
            ProjectTreeList(
                tree: tree,
                disclosure: disclosure,
                openSessionId: appState.selectedSessionId,
                openProjectId: tree.projectId(containing: appState.selectedSessionId),
                openHomeId: openHomeId,
                attention: { attention(of: $0) },
                quietLabel: { actions.state(ofRoot: $0.id) == .asleep ? String(localized: "Asleep") : nil },
                onOpen: { actions.openHome(root: $0.id) },
                onNewChat: { actions.newChat(inRoot: $0.id, list: viewModel) },
                reorder: reorder,
                onReorder: { recents.setOrder($0) },
                menu: { node, moves in menu(node, moves) },
                chatRow: { session in row(session, apiService.sessionActivity[session.id] ?? model.peerActivity[session.id]) { actions.openChat(session, in: viewModel) } }
            )
            if tree.projects.isEmpty {
                SidebarQuietActionRow(title: String(localized: "Open folder…"), showsPlus: true) { actions.openFolder() }
                    .padding(.horizontal, SidebarMetrics.treeInset)
            }
        }
        .padding(.bottom, 14)
        .onChange(of: tree.projectId(containing: appState.selectedSessionId), initial: true) { _, id in
            if let id { disclosure.setExpanded(id, true) }
        }
        .onChange(of: activeRoot, initial: true) { _, root in
            if let root { disclosure.setExpanded(root, true) }
        }
        .onChange(of: disclosure.expanded) { old, next in
            for root in next.subtracting(old) { actions.warmIfRoom(root: root) }
        }
        .onChange(of: runtimeManager.pool.keys.sorted(), initial: true) { _, _ in model.refreshBusy(runtimeManager: runtimeManager) }
        .onChange(of: apiService.sessionListUpdateCount) { _, _ in model.refreshBusy(runtimeManager: runtimeManager) }
        .onDisappear { model.cancelPendingWork() }
    }

    /// The attached workspace's chats read its own `sessionActivity`; another pooled runtime's read the rows its
    /// busy probe returned (one source for the project chip and the chat rows); a sleeping one's say nothing.
    private func attention(of node: ProjectTreeNode) -> ProjectAttention {
        if node.id == activeRoot {
            return ProjectAttention.make(
                sessions: node.sessions,
                activity: apiService.sessionActivity,
                unseen: apiService.unseenCompletions,
                openSessionId: openSessionId
            )
        }
        var result = ProjectAttention.make(sessions: node.sessions, activity: model.peerActivity, unseen: [], openSessionId: nil)
        if result.needsYou == 0, result.running == 0, model.busyRoots.contains(node.id) { result.running = 1 }
        return result
    }

    private func menu(_ node: ProjectTreeNode, _ moves: ProjectMoveActions) -> some View {
        CodeWorkspaceMenuItems(
            name: node.name,
            moves: moves,
            onNewChat: { actions.newChat(inRoot: node.id, list: viewModel) },
            onSettings: { actions.openHome(root: node.id, tab: .settings) },
            isPinned: node.isPinned,
            onTogglePin: { actions.togglePinned(root: node.id) },
            onReveal: { actions.reveal(root: node.id) },
            onCopyPath: { actions.copyPath(root: node.id) },
            sleepVerdict: actions.sleepVerdict(ofRoot: node.id),
            onSleep: { actions.sleep(root: node.id) },
            onForget: { actions.forget(root: node.id) },
            onOpenInDesign: designStore != nil && node.id == activeRoot ? {
                designStore?.openInDesignRequest = OpenInDesignRequest(name: node.name, source: .workspace(seedPage: nil))
            } : nil
        )
    }
}

/// The composer's place while a sleeping workspace's runtime starts under its read-only transcript.
struct StartingWorkspaceBar: View {
    let name: String

    var body: some View {
        HStack(spacing: 8) {
            MokunSpinner(size: .mini)
            Text("Starting \(name)…")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, minHeight: MokunControlSize.row * 2, alignment: .center)
        .homeCard()
        .accessibilityElement(children: .combine)
    }
}
