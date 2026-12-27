import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// The transcript draws one rail row per turn: hollow tool-call carriers vanish, reasoning without a
/// rail folds into a thinking step, and the row knows how long the turn took.
final class CompanionTranscriptRailTests: XCTestCase {
    private func message(_ fields: [String: Any]) throws -> ChatMessage {
        var all: [String: Any] = ["id": "m1", "role": "assistant"]
        all.merge(fields) { _, new in new }
        return try JSONDecoder().decode(ChatMessage.self, from: JSONSerialization.data(withJSONObject: all))
    }

    private func step(_ id: String, phase: String, started: Double?, completed: Double? = nil) throws -> TurnStepSnapshot {
        var fields: [String: Any] = ["id": id, "kind": "tool", "phase": phase, "title": "Read", "summary": "", "icon": "tool"]
        if let started { fields["startedAt"] = started }
        if let completed { fields["completedAt"] = completed }
        return try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: fields))
    }

    func testAToolCallCarrierWithOnlyReasoningIsHollow() throws {
        XCTAssertTrue(try message(["text": "  ", "reasoning": "plan the search"]).isHollowAssistantRow)
        XCTAssertFalse(try message(["text": "Done."]).isHollowAssistantRow)
        XCTAssertFalse(try message(["role": "user", "text": ""]).isHollowAssistantRow)
        XCTAssertFalse(try message(["text": "", "citations": [["url": "https://a.example"]]]).isHollowAssistantRow)
        XCTAssertFalse(try message(["text": "", "planApproval": true]).isHollowAssistantRow)
    }

    func testReasoningWithoutARailBecomesOneCompletedThinkingStep() throws {
        let steps = try XCTUnwrap(legacyReasoningSteps(" weigh both options ", messageId: "m7"))
        XCTAssertEqual(steps.count, 1)
        XCTAssertEqual(steps[0].kind, .thinking)
        XCTAssertEqual(steps[0].phase, .completed)
        XCTAssertEqual(steps[0].reasoning, "weigh both options")
        XCTAssertNil(legacyReasoningSteps("  \n", messageId: "m7"))
        XCTAssertNil(legacyReasoningSteps(nil, messageId: "m7"))
    }

    func testElapsedRunsToNowWhileAStepIsInFlight() throws {
        let now = Date(timeIntervalSince1970: 1_000)
        let steps = [try step("a", phase: "completed", started: 960_000, completed: 970_000),
                     try step("b", phase: "running", started: 975_000)]
        XCTAssertEqual(turnElapsedMs(steps, now: now), 40_000)
    }

    func testElapsedOfAFinishedTurnEndsAtItsLastStep() throws {
        let steps = [try step("a", phase: "completed", started: 10_000, completed: 14_000),
                     try step("b", phase: "completed", started: 14_000, completed: 22_500)]
        XCTAssertEqual(turnElapsedMs(steps), 12_500)
        XCTAssertNil(turnElapsedMs([try step("c", phase: "completed", started: nil)]))
    }

    func testSourceChipNamesTheSiteWithoutWww() {
        XCTAssertEqual(MessageCitation(url: "https://www.wetter.example/heidelberg").chipLabel, "wetter.example")
        XCTAssertEqual(MessageCitation(url: "file:///notes/plan.md").chipLabel, "plan.md")
    }
}
