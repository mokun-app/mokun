import XCTest
@testable import MokunGUIKit

final class JumpToLatestTests: XCTestCase {
    func testOnlyAReaderWellAwayFromTheTailSeesIt() {
        XCTAssertFalse(JumpToLatest.isFar(distanceFromBottom: 40))
        XCTAssertFalse(JumpToLatest.isFar(distanceFromBottom: JumpToLatest.distance - 1))
        XCTAssertTrue(JumpToLatest.isFar(distanceFromBottom: JumpToLatest.distance))
    }
}
