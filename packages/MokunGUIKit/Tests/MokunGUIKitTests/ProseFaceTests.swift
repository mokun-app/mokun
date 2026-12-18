import XCTest
@testable import MokunGUIKit

final class ProseFaceTests: XCTestCase {
    func testCodeSurfaceReadsInSansAndChatInSerif() {
        XCTAssertEqual(ProseFace.body(isCodeSurface: true), .sans)
        XCTAssertEqual(ProseFace.body(isCodeSurface: false), .serif)
    }

    func testSansBodySitsTwoPointsUnderTheSerifAboveTheFloor() {
        XCTAssertEqual(ProseFace.serif.bodyPoints(chatPoints: 19), 19)
        XCTAssertEqual(ProseFace.sans.bodyPoints(chatPoints: 19), 17)
        XCTAssertEqual(ProseFace.sans.bodyPoints(chatPoints: 12), 11)
        XCTAssertEqual(ProseFace.serif.bodyPoints(chatPoints: 12), 12)
    }
}
