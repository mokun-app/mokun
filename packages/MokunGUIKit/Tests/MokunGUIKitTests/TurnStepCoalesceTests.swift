import XCTest
@testable import MokunGUIKit

final class TurnStepCoalesceTests: EnglishUITestCase {
    private func thought(id: String, ms: Int?, running: Bool = false) -> RailStep {
        RailStep(
            id: id,
            kind: .thinking,
            phase: running ? .running : .completed,
            title: "Thinking",
            summary: "",
            icon: .tool,
            reasoning: "r",
            startedAt: 0,
            completedAt: running ? nil : Double(ms ?? 0),
            thinkingDurationMs: ms
        )
    }

    func testThinkingStepsMergeDuration() {
        let steps = [thought(id: "t1", ms: 3_000), thought(id: "t2", ms: 6_000)]
        let merged = TurnStepCoalesce.coalesceThinking(steps)
        XCTAssertEqual(merged.count, 1)
        XCTAssertEqual(merged[0].thinkingDurationMs, 9_000)
    }

    func testUnrelatedThoughtsAreJoinedAndGrowingOnesKeepTheLongest() {
        func thought(_ id: String, _ text: String) -> RailStep {
            var step = self.thought(id: id, ms: 1_000)
            step.reasoning = text
            return step
        }
        let unrelated = TurnStepCoalesce.coalesceThinking([thought("a", "plan A"), thought("b", "check B")])
        XCTAssertEqual(unrelated[0].reasoning, "plan A\n\ncheck B")
        let growing = TurnStepCoalesce.coalesceThinking([thought("a", "plan"), thought("b", "plan then check")])
        XCTAssertEqual(growing[0].reasoning, "plan then check")
    }

    func testRepeatedTitleReadsAsCountAndRoundTrips() {
        let title = TurnStepCoalesce.repeatedTitle("Searched web", count: 2)
        XCTAssertEqual(title, "Searched web, 2 times")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase(title), "Searched web")
    }

    func testToolTitleBaseStripsOnlyANumericCountSuffix() {
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Searched web (3)"), "Searched web")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Searched web, 3 times"), "Searched web")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Opened page, 2 tabs"), "Opened page, 2 tabs")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Read file.ts  (12) "), "Read file.ts  (12)")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Ran npm (test)"), "Ran npm (test)")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Edited ()"), "Edited ()")
        XCTAssertEqual(TurnStepCoalesce.toolTitleBase("Listed (7)"), "Listed")
    }
}
