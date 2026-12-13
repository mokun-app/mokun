import SwiftUI

/// One entry of a chat list in a sidebar tree: a chat row, or an automation's runs folded into one row that
/// unfolds into the run rows.
struct ProjectTreeChatItem<Row: View>: View {
    let item: ChatListItem
    let disclosure: ProjectTreeDisclosure
    let openSessionId: String?
    @ViewBuilder let row: (SessionSummary) -> Row

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        switch item {
        case .chat(let session):
            row(session)
        case .runs(let runs):
            let isOpen = disclosure.isFoldOpen(runs, openSessionId: openSessionId)
            ChatAutomationFoldRow(
                runs: runs,
                isOpen: isOpen,
                isPinnedOpen: runs.contains(openSessionId),
                mark: runs.mark(
                    activity: apiService.sessionActivity,
                    unseen: apiService.unseenCompletions,
                    openSessionId: openSessionId
                ),
                onToggle: { withAnimation(MokunMotion.standard) { disclosure.toggleFold(runs.id) } }
            )
            if isOpen {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(runs.sessions) { session in row(session) }
                }
                .transition(.opacity)
            }
        }
    }
}

/// The project rows of a sidebar tree with their chats — the one list the Chat tab (chat projects) and the Code
/// tab (code workspaces) share: folds, "Show N more" cut-offs, attention chips. What a row's menu offers, what
/// opening it does and what its chats look like are the kind's, passed in.
struct ProjectTreeList<Tree: ProjectTreeModel, Row: View, Menu: View>: View {
    let tree: Tree
    let disclosure: ProjectTreeDisclosure
    /// The open chat: never hidden behind a cut-off or a fold.
    let openSessionId: String?
    let openProjectId: String?
    /// The project whose home is on screen.
    let openHomeId: String?
    var dropTargetId: String?
    let attention: (ProjectTreeNode) -> ProjectAttention
    var quietLabel: (ProjectTreeNode) -> String? = { _ in nil }
    let onOpen: (ProjectTreeNode) -> Void
    let onNewChat: (ProjectTreeNode) -> Void
    /// Wraps a project's block (the Chat tab's drop target).
    var wrapBlock: (ProjectTreeNode, AnyView) -> AnyView = { _, block in block }
    /// The drag of project rows; nil when the tree cannot be reordered.
    var reorder: ProjectReorderModel?
    /// Stores a new order: every project's id of the tree.
    var onReorder: (([String]) -> Void)?
    @ViewBuilder let menu: (ProjectTreeNode, ProjectMoveActions) -> Menu
    @ViewBuilder let chatRow: (SessionSummary) -> Row

    var body: some View {
        let cut = tree.visibleProjects(showsAll: disclosure.showsAllProjects, openProjectId: openProjectId)
        LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(cut.visible) { node in
                wrapBlock(node, AnyView(block(node, visible: cut.visible)))
                    // The held block travels over its neighbours.
                    .zIndex(reorder?.draggingId == node.id ? 1 : 0)
            }
            if cut.hidden > 0 {
                ProjectTreeShowMoreRow(title: String(localized: "Show \(cut.hidden) more")) {
                    withAnimation(MokunMotion.standard) { disclosure.showsAllProjects = true }
                }
            } else if disclosure.showsAllProjects, tree.projects.count > ProjectTreeCut.visibleProjectLimit {
                ProjectTreeShowMoreRow(title: String(localized: "Show less")) {
                    withAnimation(MokunMotion.standard) { disclosure.showsAllProjects = false }
                }
            }
        }
        .overlay(alignment: .top) {
            if let reorder, onReorder != nil { ProjectInsertionLine(model: reorder) }
        }
        .coordinateSpace(.named(ProjectReorderModel.space))
        .padding(.horizontal, SidebarMetrics.treeInset)
    }

    private func moves(of node: ProjectTreeNode, visible: [ProjectTreeNode]) -> ProjectMoveActions {
        guard reorder != nil, let onReorder else { return .none }
        return tree.moveActions(of: node.id, visible: visible, commit: onReorder)
    }

    /// A row's button acts, unless the press was the row being dragged.
    private func click(_ node: ProjectTreeNode, _ action: () -> Void) {
        if reorder?.swallowsClick(on: node.id) != true { action() }
    }

    private func block(_ node: ProjectTreeNode, visible: [ProjectTreeNode]) -> some View {
        let isExpanded = disclosure.isExpanded(node.id)
        let moves = moves(of: node, visible: visible)
        return VStack(alignment: .leading, spacing: 2) {
            ProjectTreeRow(
                node: node,
                chatCount: node.sessions.count,
                attention: attention(node),
                isExpanded: isExpanded,
                isSelected: openHomeId == node.id,
                isDropTarget: dropTargetId == node.id,
                quietLabel: quietLabel(node),
                onOpen: { click(node) { onOpen(node) } },
                onToggle: { click(node) { withAnimation(MokunMotion.standard) { disclosure.toggle(node.id) } } },
                onNewChat: { click(node) { onNewChat(node) } },
                moves: moves,
                menuItems: { menu(node, moves) }
            )
            .projectDragSource(node, nodes: tree.projects, model: reorder, commit: onReorder)
            if isExpanded { chats(of: node) }
        }
        // The 2 pt between two blocks belongs to the block, so a drop in the gap lands.
        .padding(.vertical, 1)
        .modifier(ReorderBlock(node: node, model: onReorder == nil ? nil : reorder))
    }

    @ViewBuilder
    private func chats(of node: ProjectTreeNode) -> some View {
        let items = tree.items(ofProject: node.id)
        let cut = ProjectTreeCut.visibleItems(
            items,
            showsAll: disclosure.showsAllChats(of: node.id),
            openSessionId: openSessionId
        )
        VStack(alignment: .leading, spacing: 2) {
            ForEach(cut.visible) { item in
                ProjectTreeChatItem(item: item, disclosure: disclosure, openSessionId: openSessionId, row: chatRow)
            }
            if cut.hidden > 0 {
                ProjectTreeShowMoreRow(title: String(localized: "Show \(cut.hidden) more chats"), lead: SidebarMetrics.leadB) {
                    withAnimation(MokunMotion.standard) { disclosure.showAllChats(of: node.id) }
                }
            } else if disclosure.showsAllChats(of: node.id), items.count > ProjectTreeCut.visibleChatLimit {
                ProjectTreeShowMoreRow(title: String(localized: "Show less"), lead: SidebarMetrics.leadB) {
                    withAnimation(MokunMotion.standard) { disclosure.showFewerChats(of: node.id) }
                }
            }
            if node.sessions.isEmpty {
                SidebarQuietActionRow(title: String(localized: "New chat"), lead: SidebarMetrics.leadB) { onNewChat(node) }
            }
        }
        .environment(\.sidebarRowLead, SidebarMetrics.leadB)
        .transition(.opacity)
    }
}

/// The block's part in a drag, present only when the tree can be reordered.
private struct ReorderBlock: ViewModifier {
    let node: ProjectTreeNode
    let model: ProjectReorderModel?

    func body(content: Content) -> some View {
        if let model {
            content.modifier(ProjectReorderModifier(node: node, model: model))
        } else {
            content
        }
    }
}
