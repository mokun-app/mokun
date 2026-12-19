import XCTest
@testable import MokunGUIKit

final class RailRunLabelsTests: EnglishUITestCase {
    func testFoldedLabel() {
        XCTAssertEqual(RailBeats.foldedLabel(3), "3 earlier steps")
        XCTAssertEqual(RailBeats.foldedLabel(1), "1 earlier step")
    }

    func testRoundSummaryNamesEditsAndSearches() {
        let round = TurnGroup.Run.Round(stepIds: ["a"], edits: 5, lookups: 1, checks: 1, checked: true, checkMs: 3000)
        XCTAssertEqual(RailRunLabels.roundSummary(round), "5 edits · 1 search")
        XCTAssertEqual(RailRunLabels.roundSummary(TurnGroup.Run.Round(stepIds: ["a"], edits: 1)), "1 edit")
        XCTAssertEqual(RailRunLabels.retries(2), "2 retries")
    }
}
