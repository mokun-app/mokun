import XCTest
@testable import MokunGUIKit

final class RailStepDurationTests: XCTestCase {
    private func tool(
        _ id: String, phase: RailStep.Phase = .completed, startedAt: TimeInterval? = nil, completedAt: TimeInterval? = nil
    ) -> RailStep {
        RailStep(
            id: id, kind: .tool, phase: phase, title: "Ran a command", summary: "", icon: .terminal,
            startedAt: startedAt, completedAt: completedAt
        )
    }

    func testSettledStepReportsItsWallTimeInSeconds() {
        let step = tool("a", startedAt: 1_700_000_000_000, completedAt: 1_700_000_042_400)
        XCTAssertEqual(RailStepDuration.settledSeconds([step]), 42)
    }

    func testMergedRowSumsItsMembers() {
        let steps = [
            tool("a", startedAt: 1_000, completedAt: 2_600),
            tool("b", phase: .failed, startedAt: 9_000, completedAt: 11_000)
        ]
        XCTAssertEqual(RailStepDuration.settledSeconds(steps), 4)
    }

    func testQuickStepsShowNoTime() {
        XCTAssertNil(RailStepDuration.settledSeconds([tool("a", startedAt: 1_000, completedAt: 1_300)]))
        XCTAssertEqual(RailStepDuration.settledSeconds([tool("a", startedAt: 1_000, completedAt: 1_600)]), 1)
    }

    func testRunningOrUnstampedStepsHaveNoSettledTime() {
        XCTAssertNil(RailStepDuration.settledSeconds([tool("a", phase: .running, startedAt: 1_000)]))
        XCTAssertNil(RailStepDuration.settledSeconds([tool("a", startedAt: 1_000)]))
        XCTAssertNil(RailStepDuration.settledSeconds([]))
    }

    func testRunningSinceIsTheStartOfTheStepInFlight() {
        let steps = [
            tool("a", startedAt: 1_000, completedAt: 2_000),
            tool("b", phase: .running, startedAt: 1_700_000_000_000)
        ]
        XCTAssertEqual(RailStepDuration.runningSince(steps), Date(timeIntervalSince1970: 1_700_000_000))
        XCTAssertNil(RailStepDuration.runningSince([steps[0]]))
    }
}
