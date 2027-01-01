import XCTest
@testable import MokunGUIKit

final class RailRunLabelsTests: EnglishUITestCase {
    func testFoldedLabel() {
        XCTAssertEqual(RailBeats.foldedLabel(3), "3 earlier steps")
        XCTAssertEqual(RailBeats.foldedLabel(1), "1 earlier step")
    }

    func testRetriesLabel() {
        XCTAssertEqual(RailRunLabels.retries(2), "2 failed first, then worked")
    }
}
