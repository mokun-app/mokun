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

    func testRunChipCarriesRoundsAndRetries() throws {
        func step(_ id: String, _ phase: RailStep.Phase, _ icon: RailStep.Icon = .write) -> Snap {
            Snap(rail: RailStep(id: id, kind: .tool, phase: phase, title: "Edited board", summary: "", subtitle: "b.html", icon: icon))
        }
        let steps = [step("a", .failed), step("b", .completed), step("c", .completed, .browser), step("d", .completed)]
        let run = TurnGroup.Run(
            id: "run_a", stepIds: ["a", "b", "c", "d"], targetLabel: "b.html", title: "Edited board",
            rounds: [.init(stepIds: ["a", "b", "c"], edits: 1, checks: 1, retries: 1, checked: true), .init(stepIds: ["d"], edits: 1)]
        )
        let group = TurnGroup(id: "g", stepIds: ["a", "b", "c", "d"], collapses: true, runs: [run], recoveredStepIds: ["a"])
        let chips = RailBeatsDisplay.project(steps, live: false, group: group).beats.flatMap(\.chips)
        XCTAssertEqual(chips.count, 1)
        let shown = try XCTUnwrap(chips.first?.run)
        XCTAssertEqual(shown.rounds.map(\.number), [1, 2])
        XCTAssertEqual(shown.rounds[0].retried.map(\.id), ["a"])
        XCTAssertEqual(chips[0].step.id, "d")
    }
}
