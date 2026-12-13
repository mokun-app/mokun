import SwiftUI

/// A drag inside the window that follows the pointer — reordering rows, moving a row onto another — without a
/// system drag session. Targets report their frames; the model names the one under the pointer that takes the
/// held value. Sources and targets of one model read the same coordinate space.
@MainActor
@Observable
final class PointerDragModel<Value: Hashable, Target: Hashable> {
    private(set) var held: Value?
    /// The target under the pointer that takes the held value.
    private(set) var target: Target?
    /// The pointer's distance from where the press began.
    private(set) var travel: CGSize = .zero
    private var frames: [Target: CGRect] = [:]
    /// The value released in this turn of the run loop.
    @ObservationIgnored private var released: Value?

    func place(_ target: Target, frame: CGRect) {
        if frames[target] != frame { frames[target] = frame }
    }

    func forget(_ target: Target) {
        if frames[target] != nil { frames[target] = nil }
    }

    func frame(of target: Target) -> CGRect? {
        frames[target]
    }

    func hold(_ value: Value) {
        held = value
        target = nil
        travel = .zero
    }

    /// The pointer moved to `point` while `value` is held. `accepts` gets the target under it (or the nearest
    /// within `reach`) and the pointer's place inside that target.
    func move(_ value: Value, to point: CGPoint, travel: CGSize, reach: CGFloat = 0, accepts: (Target, CGPoint) -> Bool) {
        if held != value { hold(value) }
        if self.travel != travel { self.travel = travel }
        let hit = Self.target(at: point, in: frames, reach: reach)
        let next = hit.flatMap { hit in
            accepts(hit.target, CGPoint(x: point.x - hit.frame.minX, y: point.y - hit.frame.minY)) ? hit.target : nil
        }
        if target != next { target = next }
    }

    /// The pointer was released: what was held and where it lands, nil when no target takes it.
    func drop() -> (value: Value, target: Target)? {
        let landed = held.flatMap { value in target.map { (value: value, target: $0) } }
        released = held
        cancel()
        Task { @MainActor in self.released = nil }
        return landed
    }

    func cancel() {
        held = nil
        target = nil
        travel = .zero
    }

    /// The release of a drag sits on a row: its buttons must not read it as their click.
    func swallowsClick(on value: Value) -> Bool {
        held == value || released == value
    }

    /// The frame under `point`, or the nearest one within `reach` of it; of two that hold it, the smaller.
    nonisolated static func target(at point: CGPoint, in frames: [Target: CGRect], reach: CGFloat) -> (target: Target, frame: CGRect)? {
        func distance(_ frame: CGRect) -> CGFloat {
            max(frame.minX - point.x, point.x - frame.maxX, frame.minY - point.y, point.y - frame.maxY, 0)
        }
        let nearest = frames
            .map { (target: $0.key, frame: $0.value, distance: distance($0.value)) }
            .min { ($0.distance, $0.frame.width * $0.frame.height, $0.frame.minY) < ($1.distance, $1.frame.width * $1.frame.height, $1.frame.minY) }
        guard let nearest, nearest.distance <= reach else { return nil }
        return (nearest.target, nearest.frame)
    }
}

enum PointerDrag {
    /// How far a press travels before it moves the row instead of clicking it.
    static let threshold: CGFloat = 5
}

extension View {
    /// The view can be held and dropped on a target of `model` that `accepts` it. Its buttons keep their click:
    /// a press that does not travel is theirs, and while it is held they are off, so the release is no click.
    func pointerDragSource<Value: Hashable, Target: Hashable>(
        _ value: Value,
        model: PointerDragModel<Value, Target>,
        isEnabled: Bool = true,
        accepts: @escaping (Target) -> Bool,
        onDrop: @escaping (Target) -> Void
    ) -> some View {
        modifier(PointerDragSource(value: value, model: model, isEnabled: isEnabled, accepts: accepts, onDrop: onDrop))
    }

    /// The view takes what a source of `model` drops on it.
    func pointerDragTarget<Value: Hashable, Target: Hashable>(_ target: Target, model: PointerDragModel<Value, Target>) -> some View {
        onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { model.place(target, frame: $0) }
            .onDisappear { model.forget(target) }
    }
}

private struct PointerDragSource<Value: Hashable, Target: Hashable>: ViewModifier {
    let value: Value
    let model: PointerDragModel<Value, Target>
    let isEnabled: Bool
    let accepts: (Target) -> Bool
    let onDrop: (Target) -> Void

    func body(content: Content) -> some View {
        content
            .disabled(model.held == value)
            .simultaneousGesture(
                DragGesture(minimumDistance: PointerDrag.threshold, coordinateSpace: .global)
                    .onChanged { model.move(value, to: $0.location, travel: $0.translation) { target, _ in accepts(target) } }
                    .onEnded { _ in
                        if let landed = model.drop() { onDrop(landed.target) }
                    },
                isEnabled: isEnabled
            )
    }
}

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
    /// The coordinate space of the tree's list: block frames and pointer positions are read in it.
    nonisolated static let space = "projectTree"

    private let drag = PointerDragModel<String, String>()
    private(set) var slot: ProjectDropSlot?
    /// The order the current slot stands for.
    @ObservationIgnored private var pendingIds: [String]?

    var draggingId: String? { drag.held }
    /// The held row's distance from its place, so it follows the pointer.
    var travel: CGFloat { drag.travel.height }

    /// Where the insertion line sits in the list: the edge of the slot's block the held row would land on.
    var insertionY: CGFloat? {
        guard let slot, let frame = drag.frame(of: slot.targetId) else { return nil }
        return slot.after ? frame.maxY : frame.minY
    }

    func begin(_ id: String) {
        drag.hold(id)
        slot = nil
        pendingIds = nil
    }

    func show(_ next: ProjectDropSlot?) {
        if slot != next { slot = next }
    }

    func finish() {
        drag.cancel()
        slot = nil
        pendingIds = nil
    }

    func place(_ id: String, frame: CGRect) {
        drag.place(id, frame: frame)
    }

    func forget(_ id: String) {
        drag.forget(id)
    }

    /// The pointer moved to `point` of the list while `id` is held. A release just past the first or the last
    /// block still lands, one far outside the list does not.
    func drag(_ id: String, to point: CGPoint, travel: CGSize, nodes: [ProjectTreeNode]) {
        if drag.held != id { begin(id) }
        var plan: (slot: ProjectDropSlot, ids: [String])?
        drag.move(id, to: point, travel: travel, reach: ProjectTreeMetrics.rowHeight) { target, inside in
            plan = self.plan(over: target, y: inside.y, rowHeight: ProjectTreeMetrics.rowHeight, nodes: nodes)
            return plan != nil
        }
        pendingIds = plan?.ids
        show(plan?.slot)
    }

    /// The pointer was released: the order to store, nil when the project stays where it is.
    func drop() -> [String]? {
        let ids = pendingIds
        _ = drag.drop()
        slot = nil
        pendingIds = nil
        return ids
    }

    /// The held row travels with the pointer, so its own buttons sit under the release: that is not a click.
    func swallowsClick(on id: String) -> Bool {
        drag.swallowsClick(on: id)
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
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .named(ProjectReorderModel.space)) } action: {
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
            Capsule()
                .fill(MokunTheme.accentFill)
                .frame(height: Self.thickness)
                .padding(.horizontal, 8)
                .offset(y: y - Self.thickness / 2)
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
            // Alongside the row's buttons: a press that does not travel is still their click.
            content.simultaneousGesture(
                DragGesture(minimumDistance: PointerDrag.threshold, coordinateSpace: .named(ProjectReorderModel.space))
                    .onChanged { model.drag(id, to: $0.location, travel: $0.translation, nodes: nodes) }
                    .onEnded { _ in
                        if let ids = model.drop() { commit(ids) }
                    }
            )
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
