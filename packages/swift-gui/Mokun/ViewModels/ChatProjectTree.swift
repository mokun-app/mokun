import Foundation

/// The Chat tab's sidebar before layout: every chat project in the runtime's display order (pinned group first,
/// then the user's order) with its unarchived chats, and the shared space's chats in one list. Pure — built from the runtime's
/// list of every project's rows and the project index; the Code tab's `SessionListCatalog` keeps its rule
/// that a list never mixes workspaces.
struct ChatProjectTree: Equatable, ProjectTreeModel {
    var projects: [ProjectTreeNode] = []
    /// The shared space's chats (`default-chat`): the "Chats" section, never a project row.
    var shared: [SessionSummary] = []
    var sharedCount = 0

    // MARK: Build

    /// `sessions` are the unarchived rows in sidebar order (`SessionListCatalog.liveAdjusted`); `projects` the
    /// chat projects in that order (never a design). An archived project and its chats are left out, and so is a row naming a project
    /// the index does not list (deleted, or not known yet): the runtime decides what such a chat is, the tree never
    /// mints a project from a row.
    static func build(
        sessions: [SessionSummary],
        projects: [ChatProject]
    ) -> ChatProjectTree {
        let archivedIds = Set(projects.filter(\.isArchived).map(\.id))
        let known = projects.filter { $0.design == nil && !$0.isArchived }
        var idByRoot: [String: String] = [:]
        for project in known { idByRoot[SessionListCatalog.standardizedRoot(project.rootPath)] = project.id }

        let knownIds = Set(known.map(\.id))
        var byProject: [String: [SessionSummary]] = [:]
        for session in sessions {
            guard let id = projectId(of: session, idByRoot: idByRoot), !archivedIds.contains(id),
                  id == ChatProject.sharedChatId || knownIds.contains(id) else { continue }
            byProject[id, default: []].append(session)
        }

        let nodes = known.filter { !$0.isSharedChatSpace }.map { project -> ProjectTreeNode in
            let rows = byProject[project.id] ?? []
            let newest = rows.map(\.recencyMillis).max()
            return ProjectTreeNode(
                id: project.id,
                name: project.name,
                rootPath: project.rootPath,
                iconId: PhosphorIcons.displayId(for: project),
                colorId: project.color,
                isPinned: project.isPinned,
                sessions: SessionListCatalog.sortedForSidebar(rows),
                activityMillis: newest ?? millis(project.updatedAt)
            )
        }
        let sharedRows = SessionListCatalog.sortedForSidebar(byProject[ChatProject.sharedChatId] ?? [])
        return ChatProjectTree(
            projects: nodes,
            shared: sharedRows,
            sharedCount: sharedRows.count
        )
    }

    /// The project a row belongs to: the runtime's `projectId`, else the project whose folder holds it. A
    /// row with no folder at all is a shared-space chat.
    static func projectId(of session: SessionSummary, idByRoot: [String: String]) -> String? {
        if let id = session.projectId?.nilIfEmpty { return id }
        guard let root = session.workspaceRoot?.nilIfEmpty else { return ChatProject.sharedChatId }
        return idByRoot[SessionListCatalog.standardizedRoot(root)]
    }

    /// Runtime milliseconds, or a legacy seconds value, as milliseconds.
    private static func millis(_ value: TimeInterval) -> TimeInterval {
        value > 1_000_000_000_000 ? value : value * 1000
    }

    // MARK: Lookup

    /// The project holding the chat `sessionId`; the shared space counts.
    func projectId(containing sessionId: String?) -> String? {
        guard let sessionId else { return nil }
        if shared.contains(where: { $0.id == sessionId }) { return ChatProject.sharedChatId }
        return projects.first { $0.sessions.contains { $0.id == sessionId } }?.id
    }

    func session(id: String) -> SessionSummary? {
        for node in projects {
            if let hit = node.sessions.first(where: { $0.id == id }) { return hit }
        }
        return shared.first { $0.id == id }
    }
}
