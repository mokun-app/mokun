import Foundation

/// Moving a project inside a sidebar tree (Chat's projects, Code's workspaces): which moves are allowed and the
/// whole id list a move produces. Pure. The tree's rule is "pinned group first, the user's order inside each
/// group", so a project only moves within its own group; the list sent on is always every project of the tree.
enum ProjectReorder {
    enum Step {
        case up
        case down
    }

    /// Every id of `nodes` after `id` moved next to `target` (before it, or after it); nil when the move is not
    /// allowed (itself, another group, an unknown id) or changes nothing.
    static func ids(moving id: String, next target: String, after: Bool, in nodes: [ProjectTreeNode]) -> [String]? {
        guard id != target,
              let moved = nodes.first(where: { $0.id == id }),
              let anchor = nodes.first(where: { $0.id == target }),
              moved.isPinned == anchor.isPinned else { return nil }
        let current = nodes.map(\.id)
        var ids = current.filter { $0 != id }
        guard let at = ids.firstIndex(of: target) else { return nil }
        ids.insert(id, at: after ? at + 1 : at)
        return ids == current ? nil : ids
    }

    /// A drop on a row: the side asked for, or — when that changes nothing because the held project already sits
    /// there (a neighbour's upper half going down, its lower half going up) — the other side, so that a drop on
    /// any row that is not the project's own place moves it.
    static func drop(
        moving id: String,
        onto target: String,
        after: Bool,
        in nodes: [ProjectTreeNode]
    ) -> (after: Bool, ids: [String])? {
        if let ids = ids(moving: id, next: target, after: after, in: nodes) { return (after, ids) }
        guard let ids = ids(moving: id, next: target, after: !after, in: nodes) else { return nil }
        return (!after, ids)
    }

    /// One place up or down among the projects that show: with "Show N more" folded, the neighbour is the
    /// next visible project of the same group.
    static func ids(
        stepping id: String,
        _ step: Step,
        in nodes: [ProjectTreeNode],
        visible: [ProjectTreeNode]
    ) -> [String]? {
        guard let moved = visible.first(where: { $0.id == id }) else { return nil }
        let group = visible.filter { $0.isPinned == moved.isPinned }
        guard let index = group.firstIndex(where: { $0.id == id }) else { return nil }
        let neighbour = step == .up ? index - 1 : index + 1
        guard group.indices.contains(neighbour) else { return nil }
        return ids(moving: id, next: group[neighbour].id, after: step == .down, in: nodes)
    }
}

/// What a project row's menu and accessibility actions can do about its place; a nil closure is a move that
/// is not possible from here.
struct ProjectMoveActions {
    var up: (() -> Void)?
    var down: (() -> Void)?

    static var none: ProjectMoveActions { ProjectMoveActions() }

    /// A project alone in its group has no place to go: the items stay out.
    var isOffered: Bool { up != nil || down != nil }
}

extension ProjectTreeModel {
    func moveActions(
        of id: String,
        visible: [ProjectTreeNode],
        commit: @escaping ([String]) -> Void
    ) -> ProjectMoveActions {
        func action(_ step: ProjectReorder.Step) -> (() -> Void)? {
            guard let ids = ProjectReorder.ids(stepping: id, step, in: projects, visible: visible) else { return nil }
            return { commit(ids) }
        }
        return ProjectMoveActions(up: action(.up), down: action(.down))
    }
}
