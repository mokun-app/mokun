import XCTest
import MokunGUIKit
@testable import MokunCompanion

/// The Companion paints `RailRows.project` rows: merged targets, thoughts bound to the next tool,
/// and a live group that folds everything before its last four rows.
final class CompanionRailRowsTests: XCTestCase {
    private func step(_ id: String, kind: String = "tool", phase: String = "completed", title: String = "Read",
                      subtitle: String? = nil, reasoning: String? = nil) throws -> TurnStepSnapshot {
        var fields: [String: Any] = ["id": id, "kind": kind, "phase": phase, "title": title, "summary": "", "icon": "tool"]
        if let subtitle { fields["subtitle"] = subtitle }
        if let reasoning { fields["reasoning"] = reasoning }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    func testSameTitleToolsMergeAndKeepTheirTargets() throws {
        let steps = [
            try step("t1", subtitle: "a.py"), try step("t2", subtitle: "b.py"), try step("t3", subtitle: "a.py")
        ]
        let rail = RailDisplay.project(steps, live: false)
        XCTAssertEqual(rail.rows.count, 1)
        XCTAssertEqual(rail.rows[0].mergedDetail, "a.py, b.py")
        XCTAssertEqual(rail.rows[0].id, "t1")
    }

    func testThoughtBindsToTheNextToolAndCarriesItsText() throws {
        let steps = [try step("th1", kind: "thinking", title: "Thought", reasoning: "Check the config first."),
                     try step("t1", subtitle: "a.py")]
        let rail = RailDisplay.project(steps, live: false)
        XCTAssertEqual(rail.rows.count, 1)
        XCTAssertEqual(rail.rows[0].thoughts, ["Check the config first."])
        XCTAssertNil(rail.rows[0].mergedDetail)
    }

    func testTrailingThoughtIsItsOwnRow() throws {
        let steps = [try step("t1", subtitle: "a.py"),
                     try step("th1", kind: "thinking", title: "Thought", reasoning: "Done.")]
        let rail = RailDisplay.project(steps, live: false)
        XCTAssertEqual(rail.rows.map(\.step.kind), [.tool, .thinking])
        XCTAssertTrue(rail.rows[1].thoughts.isEmpty)
    }

    func testLiveGroupFoldsRowsBeforeTheWindow() throws {
        let titles = ["Read", "Wrote", "Ran", "Searched", "Listed", "Fetched"]
        let steps = try titles.enumerated().map { try step("t\($0.offset)", title: $0.element) }
        let rail = RailDisplay.project(steps, live: true)
        XCTAssertEqual(rail.foldedSteps, 2)
        XCTAssertEqual(rail.visibleRows(revealingAll: false).count, 4)
        XCTAssertEqual(rail.visibleRows(revealingAll: true).count, 6)
        XCTAssertEqual(RailDisplay.project(steps, live: false).foldedSteps, 0)
    }

    func testMergedRowKeepsEveryMemberForItsExpandBody() throws {
        let rail = RailDisplay.project([try step("t1", subtitle: "a.py"), try step("t2", subtitle: "b.py")], live: false)
        XCTAssertEqual(rail.rows[0].members.map(\.id), ["t1", "t2"])
    }

    func testThoughtBeforeARunningToolRidesOnItsPulse() throws {
        let steps = [try step("t1", subtitle: "a.py"),
                     try step("th1", kind: "thinking", title: "Thought", reasoning: "Run the tests."),
                     try step("t2", phase: "running", title: "Ran a command")]
        let rail = RailDisplay.project(steps, live: true)
        XCTAssertEqual(rail.rows.map(\.id), ["t1"])
        XCTAssertEqual(rail.pulses.map(\.id), ["t2"])
        XCTAssertEqual(rail.pulses[0].thoughts, ["Run the tests."])
    }

    func testRetriedFailureRidesOnTheNextRowAndARunFoldsItsRounds() throws {
        let steps = [try step("f1", phase: "failed", title: "Wrote"), try step("t1", title: "Wrote", subtitle: "a.py")]
        let group = TurnGroup(id: "g", stepIds: ["f1", "t1"], collapses: true, recoveredStepIds: ["f1"])
        let rail = RailDisplay.project(steps, live: false, group: group)
        XCTAssertEqual(rail.rows.count, 1)
        XCTAssertEqual(rail.rows[0].retried.map(\.id), ["f1"])

        let run = TurnGroup.Run(
            id: "run_t1", stepIds: ["t1", "t2"], targetPath: "a.py", targetLabel: "a.py", title: "Edited",
            rounds: [.init(stepIds: ["t1", "t2"], edits: 1, checks: 1, checked: true)])
        let runGroup = TurnGroup(id: "g2", stepIds: ["t1", "t2"], collapses: true, runs: [run])
        let runRail = RailDisplay.project([try step("t1"), try step("t2")], live: false, group: runGroup)
        XCTAssertEqual(runRail.rows.map(\.row.kind), [.run])
        XCTAssertEqual(runRail.rows[0].run?.rounds.map(\.number), [1])
    }
}

/// The finished rail row names the thinking time in its summary, so it must not repeat it as a trailing duration.
final class CompanionRailSummaryDurationTests: XCTestCase {
    private func step(kind: String, durationMs: Int?) throws -> TurnStepSnapshot {
        var fields: [String: Any] = ["id": kind, "kind": kind, "phase": "completed", "title": "x", "summary": "", "icon": "tool"]
        if let durationMs { fields["thinkingDurationMs"] = durationMs }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    func testSummaryWithThinkingTimeCarriesADuration() throws {
        XCTAssertTrue(railSummaryCarriesDuration([try step(kind: "thinking", durationMs: 10_000)]))
    }

    func testToolOnlyAndBriefThoughtsCarryNone() throws {
        XCTAssertFalse(railSummaryCarriesDuration([try step(kind: "tool", durationMs: nil)]))
        XCTAssertFalse(railSummaryCarriesDuration([try step(kind: "thinking", durationMs: 200)]))
    }

    private func timed(_ id: String, phase: String = "completed", from start: Double?, to end: Double?) throws -> RailStep {
        var fields: [String: Any] = ["id": id, "kind": "tool", "phase": phase, "title": "Edit", "summary": "", "icon": "tool"]
        if let start { fields["startedAt"] = start }
        if let end { fields["completedAt"] = end }
        let snapshot = try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
        return snapshot.asRailStep
    }

    func testFooterSumsStepsAndRunsReportWallTime() throws {
        let steps = [try timed("a", from: 0, to: 4_000), try timed("b", from: 10_000, to: 13_000)]
        XCTAssertEqual(TurnRowDurationFooter.settledSeconds(steps, wallClock: false), 7)
        XCTAssertEqual(TurnRowDurationFooter.settledSeconds(steps, wallClock: true), 13)
    }

    func testFooterIsEmptyWhileAStepRunsOrWhenItWasInstant() throws {
        let running = [try timed("a", from: 0, to: 4_000), try timed("b", phase: "running", from: 5_000, to: nil)]
        XCTAssertNil(TurnRowDurationFooter.settledSeconds(running, wallClock: false))
        XCTAssertNil(TurnRowDurationFooter.settledSeconds(running, wallClock: true))
        XCTAssertNil(TurnRowDurationFooter.settledSeconds([try timed("c", from: 0, to: 200)], wallClock: true))
    }

    func testElapsedLabelUsesNarrowUnitsAndClampsNegatives() {
        let english = Locale(identifier: "en_US")
        XCTAssertEqual(elapsedLabel(seconds: 185, locale: english), "3m 5s")
        XCTAssertEqual(elapsedLabel(seconds: -4, locale: english), "0s")
    }

    func testOpenAllSignalIsANewValueEachTime() {
        let first = RailBodies(generation: 1, open: true)
        XCTAssertNotEqual(first, RailBodies(generation: 2, open: true))
        XCTAssertNotEqual(first, RailBodies())
    }
}
