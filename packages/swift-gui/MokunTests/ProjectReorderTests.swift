import XCTest
@testable import Mokun

/// Moving a project inside a sidebar tree: which moves are allowed, the whole id list a move produces, what a
/// drop on a row means and what "Move up" / "Move down" do. All names are invented.
@MainActor
final class ProjectReorderTests: XCTestCase {
    private func node(_ id: String, pinned: Bool = false) -> ProjectTreeNode {
        ProjectTreeNode(
            id: id, name: id, rootPath: "/Users/alice/\(id)", iconId: nil, colorId: nil, isPinned: pinned,
            sessions: [], activityMillis: 0
        )
    }

    /// Pinned: p1, p2. Unpinned: a, b, c, d.
    private var nodes: [ProjectTreeNode] { [node("p1", pinned: true), node("p2", pinned: true), node("a"), node("b"), node("c"), node("d")] }

    func testADropBeforeOrAfterARowGivesTheWholeListInTheNewOrder() {
        XCTAssertEqual(ProjectReorder.ids(moving: "d", next: "a", after: false, in: nodes), ["p1", "p2", "d", "a", "b", "c"])
        XCTAssertEqual(ProjectReorder.ids(moving: "a", next: "c", after: true, in: nodes), ["p1", "p2", "b", "c", "a", "d"])
        XCTAssertEqual(ProjectReorder.ids(moving: "p2", next: "p1", after: false, in: nodes), ["p2", "p1", "a", "b", "c", "d"])
    }

    func testAProjectNeverLeavesItsGroup() {
        XCTAssertNil(ProjectReorder.ids(moving: "a", next: "p1", after: false, in: nodes), "unpinned onto pinned")
        XCTAssertNil(ProjectReorder.ids(moving: "p1", next: "a", after: true, in: nodes), "pinned onto unpinned")
    }

    func testMovesThatChangeNothingOrNameNoOneAreRefused() {
        XCTAssertNil(ProjectReorder.ids(moving: "b", next: "b", after: true, in: nodes), "onto itself")
        XCTAssertNil(ProjectReorder.ids(moving: "b", next: "a", after: true, in: nodes), "already right after it")
        XCTAssertNil(ProjectReorder.ids(moving: "b", next: "c", after: false, in: nodes), "already right before it")
        XCTAssertNil(ProjectReorder.ids(moving: "ghost", next: "a", after: false, in: nodes))
        XCTAssertNil(ProjectReorder.ids(moving: "a", next: "ghost", after: false, in: nodes))
    }

    func testStepsMoveByOnePlaceInTheGroup() {
        let visible = nodes
        XCTAssertEqual(ProjectReorder.ids(stepping: "b", .up, in: nodes, visible: visible), ["p1", "p2", "b", "a", "c", "d"])
        XCTAssertEqual(ProjectReorder.ids(stepping: "b", .down, in: nodes, visible: visible), ["p1", "p2", "a", "c", "b", "d"])
        XCTAssertNil(ProjectReorder.ids(stepping: "a", .up, in: nodes, visible: visible), "the first of its group cannot go up into the pinned ones")
        XCTAssertNil(ProjectReorder.ids(stepping: "d", .down, in: nodes, visible: visible))
        XCTAssertNil(ProjectReorder.ids(stepping: "p2", .down, in: nodes, visible: visible), "the last pinned one stays pinned")
    }

    func testWithMoreFoldedAwayAStepStaysWithinWhatShowsButTheListIsComplete() {
        let visible = Array(nodes.prefix(4)) // p1 p2 a b; c and d hidden behind "Show 2 more"
        XCTAssertNil(ProjectReorder.ids(stepping: "b", .down, in: nodes, visible: visible), "no visible neighbour below")
        XCTAssertEqual(ProjectReorder.ids(stepping: "b", .up, in: nodes, visible: visible), ["p1", "p2", "b", "a", "c", "d"])
        XCTAssertEqual(ProjectReorder.ids(moving: "a", next: "b", after: true, in: nodes)?.count, nodes.count)
    }

    func testMoveActionsCommitTheIdsAndAreAbsentForALoneProject() {
        var committed: [[String]] = []
        let tree = Fixture(projects: nodes)
        let actions = tree.moveActions(of: "b", visible: nodes) { committed.append($0) }
        actions.up?()
        actions.down?()
        XCTAssertEqual(committed, [["p1", "p2", "b", "a", "c", "d"], ["p1", "p2", "a", "c", "b", "d"]])
        let lone = Fixture(projects: [node("x")]).moveActions(of: "x", visible: [node("x")]) { _ in }
        XCTAssertFalse(lone.isOffered)
    }

    func testADropOnANeighbourSwapsInsteadOfDoingNothing() {
        // b sits right before c: the upper half of c asks for "before c", which is where b already is.
        let down = ProjectReorder.drop(moving: "b", onto: "c", after: false, in: nodes)
        XCTAssertEqual(down?.after, true)
        XCTAssertEqual(down?.ids, ["p1", "p2", "a", "c", "b", "d"])
        // The lower half of a (right before b) asks for "after a": the other side is the move.
        let up = ProjectReorder.drop(moving: "b", onto: "a", after: true, in: nodes)
        XCTAssertEqual(up?.after, false)
        XCTAssertEqual(up?.ids, ["p1", "p2", "b", "a", "c", "d"])
        // A side that moves is kept; its own place and another group stay refused.
        XCTAssertEqual(ProjectReorder.drop(moving: "a", onto: "d", after: false, in: nodes)?.after, false)
        XCTAssertNil(ProjectReorder.drop(moving: "b", onto: "b", after: true, in: nodes))
        XCTAssertNil(ProjectReorder.drop(moving: "b", onto: "p1", after: true, in: nodes))
    }

    func testAnEndedDragLeavesNothingHeld() {
        let model = ProjectReorderModel()
        model.begin("b")
        model.show(ProjectDropSlot(targetId: "c", after: true))
        model.begin("d")
        XCTAssertEqual(model.draggingId, "d")
        XCTAssertNil(model.slot, "a new drag starts without the old line")
        model.finish()
        XCTAssertNil(model.draggingId)
    }

    func testTheDropPlanReadsTheUpperHalfAsBeforeAndTheLowerHalfAsAfter() {
        let model = ProjectReorderModel()
        XCTAssertNil(model.plan(over: "a", y: 5, rowHeight: 30, nodes: nodes), "nothing is held")
        model.begin("d")
        let before = model.plan(over: "b", y: 5, rowHeight: 30, nodes: nodes)
        XCTAssertEqual(before?.slot, ProjectDropSlot(targetId: "b", after: false))
        XCTAssertEqual(before?.ids, ["p1", "p2", "a", "d", "b", "c"])
        let after = model.plan(over: "b", y: 25, rowHeight: 30, nodes: nodes)
        XCTAssertEqual(after?.slot, ProjectDropSlot(targetId: "b", after: true))
        XCTAssertEqual(after?.ids, ["p1", "p2", "a", "b", "d", "c"])
        XCTAssertNil(model.plan(over: "p1", y: 5, rowHeight: 30, nodes: nodes), "another group takes no drop")
        model.finish()
        XCTAssertNil(model.draggingId)
    }

    /// The unpinned blocks stacked from y = 0, each one row high with the list's 2 pt between them.
    private func placed(_ model: ProjectReorderModel) -> [String: CGRect] {
        let pitch = ProjectTreeMetrics.rowHeight + 2
        var frames: [String: CGRect] = [:]
        for (index, id) in ["a", "b", "c", "d"].enumerated() {
            frames[id] = CGRect(x: 0, y: CGFloat(index) * pitch, width: 240, height: pitch)
            model.place(id, frame: frames[id]!)
        }
        return frames
    }

    func testAPointerDragShowsTheSlotAndTheReleaseHandsOnTheOrder() throws {
        let model = ProjectReorderModel()
        let frames = placed(model)
        let b = try XCTUnwrap(frames["b"])
        model.drag("d", to: CGPoint(x: 40, y: b.minY + 4), travel: CGSize(width: 0, height: -60), nodes: nodes)
        XCTAssertEqual(model.draggingId, "d")
        XCTAssertEqual(model.travel, -60)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "b", after: false))
        XCTAssertEqual(model.insertionY, b.minY)
        model.drag("d", to: CGPoint(x: 40, y: b.maxY - 4), travel: CGSize(width: 0, height: -40), nodes: nodes)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "b", after: true))
        XCTAssertEqual(model.insertionY, b.maxY)
        XCTAssertEqual(model.drop(), ["p1", "p2", "a", "b", "d", "c"])
        XCTAssertNil(model.draggingId)
        XCTAssertNil(model.insertionY)
        XCTAssertEqual(model.travel, 0)
        XCTAssertNil(model.drop(), "a second release has nothing left to store")
    }

    func testAReleaseOnItsOwnPlaceOrFarOutsideTheListMovesNothing() throws {
        let model = ProjectReorderModel()
        let frames = placed(model)
        let d = try XCTUnwrap(frames["d"])
        model.drag("d", to: CGPoint(x: 40, y: d.midY), travel: CGSize(width: 0, height: 3), nodes: nodes)
        XCTAssertNil(model.slot)
        XCTAssertNil(model.drop())
        model.drag("a", to: CGPoint(x: 40, y: d.maxY + ProjectTreeMetrics.rowHeight * 3), travel: CGSize(width: 0, height: 300), nodes: nodes)
        XCTAssertNil(model.slot, "far below the last block")
        XCTAssertNil(model.drop())
        model.drag("a", to: CGPoint(x: 40, y: d.maxY + 6), travel: CGSize(width: 0, height: 120), nodes: nodes)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "d", after: true), "just past the last block still lands")
        XCTAssertEqual(model.drop(), ["p1", "p2", "b", "c", "d", "a"])
    }

    func testTheTargetIsTheFrameUnderThePointerOrTheNearestWithinReach() {
        typealias Drag = PointerDragModel<String, String>
        let frames = ["a": CGRect(x: 0, y: 0, width: 200, height: 30), "b": CGRect(x: 0, y: 30, width: 200, height: 90)]
        func hit(_ x: CGFloat, _ y: CGFloat, reach: CGFloat = 30) -> String? {
            Drag.target(at: CGPoint(x: x, y: y), in: frames, reach: reach)?.target
        }
        XCTAssertEqual(hit(50, 12), "a")
        XCTAssertEqual(hit(50, 100), "b", "an unfolded block is one target")
        XCTAssertEqual(hit(50, -20), "a")
        XCTAssertEqual(hit(50, 140), "b")
        XCTAssertNil(hit(50, 160))
        XCTAssertNil(hit(260, 12), "far beside the list")
        XCTAssertNil(hit(50, -1, reach: 0), "without reach only the frame itself counts")
        XCTAssertNil(Drag.target(at: .zero, in: [:], reach: 30))
        let nested = ["block": CGRect(x: 0, y: 0, width: 200, height: 120), "row": CGRect(x: 0, y: 40, width: 200, height: 30)]
        XCTAssertEqual(Drag.target(at: CGPoint(x: 10, y: 50), in: nested, reach: 0)?.target, "row", "the smaller of two that hold the pointer")
    }

    func testAHeldValueLandsOnlyOnATargetThatAcceptsIt() {
        let drag = PointerDragModel<String, String>()
        drag.place("garden", frame: CGRect(x: 0, y: 0, width: 200, height: 30))
        drag.place("kiln", frame: CGRect(x: 0, y: 30, width: 200, height: 30))
        let accepts: (String, CGPoint) -> Bool = { target, _ in target != "garden" }
        drag.move("chat", to: CGPoint(x: 20, y: 10), travel: CGSize(width: 0, height: 4), accepts: accepts)
        XCTAssertEqual(drag.held, "chat")
        XCTAssertNil(drag.target, "its own project takes no drop")
        XCTAssertNil(drag.drop())
        drag.move("chat", to: CGPoint(x: 20, y: 44), travel: CGSize(width: 0, height: 40), accepts: accepts)
        XCTAssertEqual(drag.target, "kiln")
        let landed = drag.drop()
        XCTAssertEqual(landed?.value, "chat")
        XCTAssertEqual(landed?.target, "kiln")
        XCTAssertNil(drag.held)
        drag.forget("kiln")
        drag.move("chat", to: CGPoint(x: 20, y: 44), travel: .zero, accepts: accepts)
        XCTAssertNil(drag.target, "a target that left the screen takes nothing")
    }

    func testAnUnfoldedBlockMovesPastItsNeighbourWithoutLeavingItsOwnChatsFirst() {
        let model = ProjectReorderModel()
        let block = ProjectTreeMetrics.blockHeight
        // a is unfolded and ten rows high; b, c and d follow, one row each.
        model.place("a", frame: CGRect(x: 0, y: 0, width: 240, height: block * 10))
        for (index, id) in ["b", "c", "d"].enumerated() {
            model.place(id, frame: CGRect(x: 0, y: block * CGFloat(10 + index), width: 240, height: block))
        }
        func carry(_ rows: CGFloat) {
            model.drag("a", to: CGPoint(x: 40, y: block * (0.5 + rows)), travel: CGSize(width: 0, height: block * rows), nodes: nodes)
        }
        carry(0.3)
        XCTAssertNil(model.slot, "still over its own last row")
        carry(1)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "b", after: true))
        carry(2.4)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "c", after: true))
        carry(8)
        XCTAssertEqual(model.slot, ProjectDropSlot(targetId: "d", after: true), "the group's end holds it")
        XCTAssertEqual(model.drop(), ["p1", "p2", "b", "c", "d", "a"])
    }

    func testTheHeldBlockStaysUnderThePointerWhileTheListScrolls() {
        let model = ProjectReorderModel()
        let frames = placed(model)
        model.drag("d", to: CGPoint(x: 40, y: 10), travel: CGSize(width: 0, height: -90), nodes: nodes)
        XCTAssertEqual(model.travel, -90)
        for (id, frame) in frames { model.place(id, frame: frame.offsetBy(dx: 0, dy: 50)) }
        XCTAssertEqual(model.travel, -140, "its place moved down by 50, the pointer did not")
    }
}

private struct Fixture: ProjectTreeModel {
    var projects: [ProjectTreeNode]
}
