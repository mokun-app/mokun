import Foundation

/// What a sidebar tree lists: chat projects (Chat tab) or code workspaces (Code tab). The rows, folds, cut-offs
/// and attention chips are the same; what a project is, and what its row menu offers, is the kind's.
enum ProjectKind: Equatable {
    case chat
    case code
}

/// One row of a sidebar tree before layout: a project (a chat project or a code workspace) with its unarchived chats.
struct ProjectTreeNode: Identifiable, Equatable {
    let id: String
    let name: String
    let rootPath: String
    /// Phosphor id and palette id the badge draws; nil falls back to the catalog defaults.
    let iconId: String?
    let colorId: String?
    let isPinned: Bool
    /// Pinned chats first, then newest.
    let sessions: [SessionSummary]
    /// Newest chat's recency; a project without chats falls back to its own recency.
    let activityMillis: TimeInterval
}

/// The part of a tree both tabs share: the node list, its lookups and the "Show more" cut-offs.
protocol ProjectTreeModel {
    var projects: [ProjectTreeNode] { get }
}

/// How much of a tree shows before "Show more".
enum ProjectTreeCut {
    /// Projects shown before "Show more": about five collapsed rows fit under the nav rows of a 760 pt
    /// window beside the open project's expanded chats. @provenance design
    static let visibleProjectLimit = 5
    /// Chats shown inside an expanded project before "Show more chats". @provenance design
    static let visibleChatLimit = 8

    /// The first `limit` items, plus the item holding the open chat when it is further down; a fold counts as one.
    static func visibleItems(
        _ items: [ChatListItem],
        showsAll: Bool,
        openSessionId: String?,
        limit: Int = visibleChatLimit
    ) -> (visible: [ChatListItem], hidden: Int) {
        guard !showsAll, items.count > limit else { return (items, 0) }
        let visible = items.enumerated().filter { $0.offset < limit || $0.element.contains(openSessionId) }.map(\.element)
        return (visible, items.count - visible.count)
    }
}

extension ProjectTreeModel {
    /// The project holding the chat `sessionId`.
    func projectId(containing sessionId: String?) -> String? {
        guard let sessionId else { return nil }
        return projects.first { $0.sessions.contains { $0.id == sessionId } }?.id
    }

    /// The chats of one project (a project home's list): pinned first, then newest.
    func sessions(ofProject projectId: String) -> [SessionSummary] {
        projects.first { $0.id == projectId }?.sessions ?? []
    }

    /// The chat list of a project as the sidebar shows it, automation runs folded.
    func items(ofProject projectId: String) -> [ChatListItem] {
        ChatListFold.items(sessions(ofProject: projectId), scope: projectId)
    }

    /// The first `limit` projects, plus the open chat's project when it is further down: it is never hidden.
    /// `hidden` is what "Show N more" would reveal.
    func visibleProjects(
        showsAll: Bool,
        openProjectId: String?,
        limit: Int = ProjectTreeCut.visibleProjectLimit
    ) -> (visible: [ProjectTreeNode], hidden: Int) {
        guard !showsAll, projects.count > limit else { return (projects, 0) }
        let visible = projects.enumerated().filter { $0.offset < limit || $0.element.id == openProjectId }.map(\.element)
        return (visible, projects.count - visible.count)
    }
}

/// What a collapsed project row says about its chats, from the runtime's `sessionActivity` and
/// `unseenCompletions` — the same meanings the chat rows' status marks carry, never re-derived from transcripts.
struct ProjectAttention: Equatable {
    /// Chats waiting for the user's approval or answer.
    var needsYou = 0
    var running = 0
    /// A run finished in the background and its chat was not opened since.
    var hasUnseenResult = false

    var isQuiet: Bool { needsYou == 0 && running == 0 && !hasUnseenResult }

    /// The chat on screen has its result in view; it never counts as unseen.
    static func make(
        sessions: [SessionSummary],
        activity: [String: SessionActivity],
        unseen: Set<String>,
        openSessionId: String?
    ) -> ProjectAttention {
        var result = ProjectAttention()
        for session in sessions {
            switch SessionRowStatus(activity[session.id]) {
            case .needsApproval, .needsInput: result.needsYou += 1
            case .running: result.running += 1
            case .idle where unseen.contains(session.id) && session.id != openSessionId: result.hasUnseenResult = true
            case .idle, .failed: break
            }
        }
        return result
    }
}
