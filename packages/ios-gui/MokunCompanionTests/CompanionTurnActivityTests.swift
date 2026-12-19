import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// A turn's one activity line: the rows the sheet shows counted, failures only when no later step retried
/// them, and a turn of thoughts alone read as its thought.
final class CompanionTurnActivityTests: XCTestCase {
    private func step(_ id: String, kind: String = "tool", phase: String = "completed", started: Double? = nil,
                      completed: Double? = nil, thinkingMs: Int? = nil, icon: String = "tool",
                      title: String = "Read") throws -> TurnStepSnapshot {
        var fields: [String: Any] = ["id": id, "kind": kind, "phase": phase, "title": title, "summary": "", "icon": icon]
        if let started { fields["startedAt"] = started }
        if let completed { fields["completedAt"] = completed }
        if let thinkingMs { fields["thinkingDurationMs"] = thinkingMs }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    /// Five steps, three rows: the retried write rides on its retry, and the sheet shows three lines.
    func testCountsTheSheetsRowsAndTheFailuresNobodyRetried() throws {
        let steps = [
            try step("think", kind: "thinking", thinkingMs: 2_000),
            try step("search", started: 1_000, completed: 4_000),
            try step("verify", phase: "failed", started: 4_000, completed: 9_000),
            try step("write", phase: "failed", started: 9_000, completed: 10_000),
            try step("write-again", started: 10_000, completed: 36_000),
        ]
        let groups = [TurnGroup(id: "g", stepIds: steps.map(\.id), collapses: true, recoveredStepIds: ["write"])]
        let summary = try XCTUnwrap(TurnActivitySummary.of(steps, groups: groups))

        XCTAssertEqual(summary.toolRows, 3)
        XCTAssertEqual(summary.failedRows, 1)
        XCTAssertEqual(summary.lastFailure?.id, "verify")
        XCTAssertEqual(summary.elapsedMs, 35_000)
        XCTAssertEqual(summary.stepsText, String(localized: "\(3) steps"))
        XCTAssertEqual(summary.failedText, String(localized: "\(1) failed"))
        XCTAssertEqual(summary.accessibilityText, "\(summary.headline), \(String(localized: "\(1) failed"))")
    }

    func testARetriedFailureLeavesNoFailedCount() throws {
        let steps = [try step("a", phase: "failed"), try step("b")]
        let groups = [TurnGroup(id: "g", stepIds: ["a", "b"], collapses: true, recoveredStepIds: ["a"])]
        let summary = try XCTUnwrap(TurnActivitySummary.of(steps, groups: groups))

        XCTAssertEqual(summary.failedRows, 0)
        XCTAssertNil(summary.lastFailure)
        XCTAssertNil(summary.failedText)
        XCTAssertEqual(summary.accessibilityText, summary.headline)
    }

    func testATurnOfThoughtsAloneReadsAsItsThought() throws {
        let brief = try XCTUnwrap(TurnActivitySummary.of([try step("t", kind: "thinking", thinkingMs: 100)], groups: []))
        XCTAssertNil(brief.stepsText)
        XCTAssertEqual(brief.headline, String(localized: "Thought briefly"))

        let long = try XCTUnwrap(TurnActivitySummary.of([try step("t", kind: "thinking", thinkingMs: 8_000)], groups: []))
        XCTAssertEqual(long.headline, formatThoughtDuration(8_000))
    }

    func testAnAnswerWithoutToolsOrThoughtsHasNoActivity() throws {
        XCTAssertNil(TurnActivitySummary.of([try step("a", kind: "answer")], groups: []))
        XCTAssertNil(TurnActivitySummary.of([], groups: []))
    }

    /// Repeats of one call are one row, as the sheet draws them.
    func testRepeatsOfOneCallCountOnce() throws {
        let steps = [try step("a", completed: 1), try step("b", completed: 2), try step("c", completed: 3)]
        let summary = try XCTUnwrap(TurnActivitySummary.of(steps, groups: [TurnGroup(id: "g", stepIds: ["a", "b", "c"], collapses: true)]))
        XCTAssertEqual(summary.toolRows, 1)
    }

    func testAPlanItemNamesItsPositionWhileItRuns() {
        let todos = [
            CompanionTodo(id: "1", content: "Read the flow", status: "completed"),
            CompanionTodo(id: "2", content: "Adjust the tests", status: "in_progress"),
            CompanionTodo(id: "3", content: "Update README", status: "pending"),
        ]
        let item = TurnLivePlanItem(todos: todos)
        XCTAssertEqual(item?.position, "2/3")
        XCTAssertEqual(item?.content, "Adjust the tests")
        XCTAssertNil(TurnLivePlanItem(todos: []))
        XCTAssertNil(TurnLivePlanItem(todos: [CompanionTodo(id: "1", content: "Done", status: "completed")]))
    }

    func testAnEarlierTurnsPlanIsNeverNamedAsTheStepInPlay() {
        let todos = [
            CompanionTodo(id: "1", content: "Read the flow", status: "completed", current: false),
            CompanionTodo(id: "2", content: "Adjust the tests", status: "in_progress", current: false),
        ]
        XCTAssertNil(TurnLivePlanItem(todos: todos))
    }

    /// Reads and searches of one thought are one Explored row; the write after them stays its own.
    func testLookupsOfOneThoughtFoldIntoOneRow() throws {
        let steps = [
            try step("think", kind: "thinking", thinkingMs: 2_000),
            try step("r1", icon: "read", title: "Read"),
            try step("s1", icon: "search", title: "Searched"),
            try step("r2", icon: "read", title: "Read"),
            try step("w1", icon: "write", title: "Edited"),
        ]
        let groups = [TurnGroup(id: "g", stepIds: steps.map(\.id), collapses: true)]
        let rows = turnActivityRows(steps, groups: groups)
        XCTAssertEqual(rows.map(\.chip.kind), [.explore, .tool])
        XCTAssertEqual(rows.first?.steps.map(\.id), ["r1", "s1", "r2"])
    }

    func testTheThinkingClockCountsSecondsFromTheThoughtsStart() {
        let now = Date(timeIntervalSince1970: 1_000)
        XCTAssertEqual(TurnThinkingClock.label(startedAt: nil, now: now), String(localized: "Thinking"))
        let label = TurnThinkingClock.label(startedAt: 996_000, now: now)
        XCTAssertEqual(label, String(localized: "Thinking \(elapsedLabel(seconds: 4))"))
    }
}
