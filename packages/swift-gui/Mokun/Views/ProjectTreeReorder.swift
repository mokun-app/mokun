import SwiftUI

/// Where a dragged project row would land: next to `targetId`, above it or below its block.
struct ProjectDropSlot: Equatable {
    let targetId: String
    let after: Bool
}

/// The drag of a project row inside a sidebar tree: which row is held, how far it has travelled and where it
/// would land. One per tree; the Chat and the Code tab share it.
@MainActor
@Observable
final class ProjectReorderModel {
    private let drag = PointerDragModel<String, String>()
    private(set) var slot: ProjectDropSlot?
    /// The order the current slot stands for.
    @ObservationIgnored private var pendingIds: [String]?
    /// The held block's frame when it was picked up.
    private var origin: CGRect?

    var draggingId: String? { drag.held }
    /// The held block's distance from its place, so it follows the pointer, also while the list scrolls below it.
    var travel: CGFloat {
        guard let origin, let now = drag.held.flatMap(drag.frame(of:)) else { return drag.travel.height }
        return drag.travel.height - (now.minY - origin.minY)
    }

    /// Where the insertion line sits in the window: the edge of the slot's block the held row would land on.
    var insertionY: CGFloat? {
        guard let slot, let frame = drag.frame(of: slot.targetId) else { return nil }
        return slot.after ? frame.maxY : frame.minY
    }

    func begin(_ id: String) {
        drag.hold(id)
        origin = drag.frame(of: id)
        slot = nil
        pendingIds = nil
    }

    func show(_ next: ProjectDropSlot?) {
        if slot != next { slot = next }
    }

    func finish() {
        drag.cancel()
        origin = nil
        slot = nil
        pendingIds = nil
    }

    func place(_ id: String, frame: CGRect) {
        drag.place(id, frame: frame)
    }

    func forget(_ id: String) {
        drag.forget(id)
    }

    /// The pointer moved to `point` of the window while `id` is held. A release just past the first or the last
    /// block still lands, one far outside the list does not.
    func drag(_ id: String, to point: CGPoint, travel: CGSize, nodes: [ProjectTreeNode]) {
        if drag.held != id { begin(id) }
        var plan: (slot: ProjectDropSlot, ids: [String])?
        let landing = landing(of: id, at: point, travel: travel, nodes: nodes)
        drag.move(id, to: landing, travel: travel, reach: ProjectTreeMetrics.rowHeight) { target, inside in
            plan = self.plan(over: target, y: inside.y, rowHeight: ProjectTreeMetrics.rowHeight, nodes: nodes)
            return plan != nil
        }
        pendingIds = plan?.ids
        show(plan?.slot)
    }

    /// The point that picks the slot: the pointer, or — for an unfolded block on its way down — the block's last
    /// row, so it moves past its neighbour without being carried over its own chats first.
    private func landing(of id: String, at point: CGPoint, travel: CGSize, nodes: [ProjectTreeNode]) -> CGPoint {
        guard travel.height > 0, let origin, let held = nodes.first(where: { $0.id == id }) else { return point }
        let groupEnd = nodes.filter { $0.isPinned == held.isPinned }.compactMap { drag.frame(of: $0.id)?.maxY }.max() ?? point.y
        let lastRow = point.y + max(0, origin.height - ProjectTreeMetrics.blockHeight)
        return CGPoint(x: point.x, y: min(lastRow, max(point.y, groupEnd)))
    }

    /// The pointer was released: the order to store, nil when the project stays where it is.
    func drop() -> [String]? {
        let ids = pendingIds
        _ = drag.drop()
        origin = nil
        slot = nil
        pendingIds = nil
        return ids
    }

    /// The ids a drop on `target` would store, and which side of it; nil when this drop changes nothing.
    func plan(over target: String, y: CGFloat, rowHeight: CGFloat, nodes: [ProjectTreeNode]) -> (slot: ProjectDropSlot, ids: [String])? {
        guard let draggingId else { return nil }
        let after = y > rowHeight / 2
        guard let drop = ProjectReorder.drop(moving: draggingId, onto: target, after: after, in: nodes) else { return nil }
        return (ProjectDropSlot(targetId: target, after: drop.after), drop.ids)
    }
}

/// A project's block while a row is dragged: it reports its frame and — when it is the held one — follows the
/// pointer as a raised card.
struct ProjectReorderModifier: ViewModifier {
    let node: ProjectTreeNode
    let model: ProjectReorderModel

    func body(content: Content) -> some View {
        let isHeld = model.draggingId == node.id
        content
            .background {
                if isHeld {
                    SidebarRowBackground(cornerRadius: SidebarMetrics.rowCornerRadius, isSelected: true, hoverFill: .clear)
                }
            }
            .offset(y: isHeld ? model.travel : 0)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: {
                model.place(node.id, frame: $0)
            }
            .onDisappear { model.forget(node.id) }
    }
}

/// The line between two blocks where the held row would land; drawn over the list, so the held card never hides it.
struct ProjectInsertionLine: View {
    let model: ProjectReorderModel

    var body: some View {
        if let y = model.insertionY {
            GeometryReader { list in
                Capsule()
                    .fill(MokunTheme.accentFill)
                    .frame(height: Self.thickness)
                    .padding(.horizontal, 8)
                    .offset(y: y - list.frame(in: .global).minY - Self.thickness / 2)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }

    private static let thickness: CGFloat = 2
}

extension View {
    /// The row that is held while a project moves; `commit` stores the order when it lands somewhere else.
    func projectDragSource(
        _ node: ProjectTreeNode,
        nodes: [ProjectTreeNode],
        model: ProjectReorderModel?,
        commit: (([String]) -> Void)?
    ) -> some View {
        modifier(ProjectDragSource(id: node.id, nodes: nodes, model: model, commit: commit))
    }
}

private struct ProjectDragSource: ViewModifier {
    let id: String
    let nodes: [ProjectTreeNode]
    let model: ProjectReorderModel?
    let commit: (([String]) -> Void)?

    func body(content: Content) -> some View {
        if let model, let commit {
            content.overlay(PointerDragSensor(
                onMove: { point, travel in model.drag(id, to: point, travel: travel, nodes: nodes) },
                onDrop: { if let ids = model.drop() { commit(ids) } },
                onCancel: { model.finish() }
            ))
        } else {
            content
        }
    }
}

/// "Move up" and "Move down" in a project row's menu, for the keyboard and VoiceOver as much as for the mouse.
struct ProjectMoveMenuItems: View {
    let moves: ProjectMoveActions

    var body: some View {
        if moves.isOffered {
            Button { moves.up?() } label: { Label("Move up", systemImage: "arrow.up") }
                .disabled(moves.up == nil)
            Button { moves.down?() } label: { Label("Move down", systemImage: "arrow.down") }
                .disabled(moves.down == nil)
        }
    }
}
