import XCTest
@testable import MokunGUIKit

final class RailDisplayTests: EnglishUITestCase {
    private struct Snap: RailSnapshot, Equatable {
        var rail: RailStep
        var command: String?

        var id: String { rail.id }
        var asRailStep: RailStep { rail }
        var railThoughtText: String { rail.reasoning ?? "" }
        func applyingRailStep(_ next: RailStep) -> Snap { Snap(rail: next, command: command) }
    }

    private func tool(
        _ id: String, _ phase: RailStep.Phase = .completed, title: String = "Read",
        target: String? = nil, additions: Int? = nil
    ) -> Snap {
        Snap(rail: RailStep(
            id: id, kind: .tool, phase: phase, title: title, summary: "", subtitle: target,
            icon: .read, additions: additions
        ), command: id)
    }

    private func thought(_ id: String, _ phase: RailStep.Phase = .completed, text: String = "idea") -> Snap {
        Snap(rail: RailStep(
            id: id, kind: .thinking, phase: phase, title: "Thought", summary: "", icon: .tool, reasoning: text
        ), command: nil)
    }

    func testFinishedThoughtBeforeRunningToolRidesOnItsPulse() {
        let projection = RailDisplay.project(
            [tool("t1", target: "a.py"), thought("th1", text: "check beds"), tool("t2", .running, title: "Ran a command")],
            live: true
        )
        XCTAssertEqual(projection.rows.map(\.id), ["t1"])
        XCTAssertEqual(projection.rows[0].thoughts, [])
        XCTAssertEqual(projection.pulses.map(\.id), ["t2"])
        XCTAssertEqual(projection.pulses[0].thoughts, ["check beds"])
    }

    func testOnlyTheFirstOfSeveralToolsInFlightTakesTheThought() {
        let pulses = RailDisplay.pulses([thought("th1"), tool("t1", .running), tool("t2", .pending, title: "Searched web")])
        XCTAssertEqual(pulses.map(\.id), ["t1", "t2"])
        XCTAssertEqual(pulses.map(\.thoughts), [["idea"], []])
    }

    func testRunningThoughtStaysOutOfThePulse() {
        let live = thought("th1", .running)
        let projection = RailDisplay.project([tool("t1"), live, tool("t2", .running)], live: true)
        XCTAssertEqual(projection.pulses[0].thoughts, [])
        XCTAssertEqual(projection.rows.map(\.id), ["t1"])
    }

    func testAThoughtAfterAFinishedToolWithNothingRunningStaysAThoughtRow() {
        let projection = RailDisplay.project([tool("t1"), thought("th1")], live: true)
        XCTAssertEqual(projection.rows.map(\.row.kind), [.tool, .thought])
        XCTAssertTrue(projection.pulses.isEmpty)
    }

    func testNothingIsSettledOutsideALiveGroup() {
        let projection = RailDisplay.project([thought("th1"), tool("t1", .running)], live: false)
        XCTAssertEqual(projection.rows.map(\.id), ["t1"])
        XCTAssertEqual(projection.rows[0].thoughts, ["idea"])
        XCTAssertTrue(projection.pulses.isEmpty)
    }

    func testMergedRowKeepsEveryMemberAndSumsTheDiff() throws {
        let projection = RailDisplay.project(
            [tool("t1", target: "a", additions: 2), tool("t2", target: "b", additions: 3), tool("t3", target: "c")],
            live: false
        )
        let row = try XCTUnwrap(projection.rows.first)
        XCTAssertEqual(projection.rows.count, 1)
        XCTAssertEqual(row.members.map(\.id), ["t1", "t2", "t3"])
        XCTAssertEqual(row.step.rail.additions, 5)
        XCTAssertEqual(row.step.command, "t3")
        XCTAssertEqual(row.step.rail.title, "Read, 3 times")
        XCTAssertEqual(row.mergedDetail, "a, b, c")
    }

    func testWindowCountsTheSettledRowsOnly() {
        var steps = (1...6).map { tool("t\($0)", title: "Step \($0)") }
        steps.append(tool("run", .running, title: "Live"))
        let projection = RailDisplay.project(steps, live: true)
        XCTAssertEqual(projection.rows.count, 6)
        XCTAssertEqual(projection.visibleFrom, 2)
        XCTAssertEqual(projection.foldedSteps, 2)
        XCTAssertEqual(projection.visibleRows(revealingAll: true).count, 6)
        XCTAssertEqual(projection.visibleRows(revealingAll: false).count, 4)
    }

    func testBeatsBindThoughtTextAndChipsToSnapshots() throws {
        let projection = RailBeatsDisplay.project([
            thought("th1", text: "look first"), thought("th2", text: "then read"),
            tool("t1", target: "a.py", additions: 2), tool("t2", target: "b.py", additions: 3),
            thought("th3", .running, text: "now"),
        ], live: true)
        XCTAssertEqual(projection.beats.map(\.id), ["th1", "th3"])
        let first = try XCTUnwrap(projection.beats.first)
        XCTAssertTrue(first.thought.contains("look first") && first.thought.contains("then read"))
        XCTAssertFalse(first.streaming)
        XCTAssertEqual(first.chips.map(\.id), ["t1"])
        XCTAssertEqual(first.chips[0].chip.kind, .tool)
        XCTAssertEqual(first.chips[0].members.map(\.id), ["t1", "t2"])
        XCTAssertEqual(first.chips[0].step.rail.additions, 5)
        XCTAssertEqual(first.chips[0].step.rail.title, "Read")
        XCTAssertTrue(projection.beats[1].streaming)
        XCTAssertEqual(projection.newestThoughtBeatId, "th3")
    }

    func testRunningToolStaysAChipOfItsBeat() throws {
        let projection = RailBeatsDisplay.project([thought("th1"), tool("t1", .running, title: "Ran a command")], live: true)
        let chip = try XCTUnwrap(projection.beats.first?.chips.first)
        XCTAssertEqual(chip.chip.phase, .running)
        XCTAssertEqual(chip.step.id, "t1")
    }
}
