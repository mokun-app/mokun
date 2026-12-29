import XCTest
@testable import MokunGUIKit

final class ScrollEdgeFadeTests: XCTestCase {
    private let strip = ScrollEdgeExtent(offset: 100, content: 900, visible: 600)

    func testWheelDownScrollsTowardTheTrailingEdge() {
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: -1, precise: false), 100 + ScrollEdgeExtent.lineStep)
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: 20, precise: true), 80)
    }

    func testOffsetClampsToTheScrollableRange() {
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: -50, precise: false), 300)
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: 50, precise: false), 0)
    }

    func testEdgesAndHorizontalGesturesPassThroughToThePage() {
        let atEnd = ScrollEdgeExtent(offset: 300, content: 900, visible: 600)
        XCTAssertNil(atEnd.offset(wheelDeltaX: 0, deltaY: -1, precise: false))
        XCTAssertNil(strip.offset(wheelDeltaX: 8, deltaY: 2, precise: true))
        let fits = ScrollEdgeExtent(offset: 0, content: 500, visible: 600)
        XCTAssertNil(fits.offset(wheelDeltaX: 0, deltaY: -1, precise: false))
    }

    func testFadesOnlyTheEdgesWithHiddenContent() {
        XCTAssertTrue(strip.hidesLeading)
        XCTAssertTrue(strip.hidesTrailing)
        let start = ScrollEdgeExtent(offset: 0, content: 900, visible: 600)
        XCTAssertFalse(start.hidesLeading)
        XCTAssertTrue(start.hidesTrailing)
        let fits = ScrollEdgeExtent(offset: 0, content: 500, visible: 600)
        XCTAssertFalse(fits.hidesLeading)
        XCTAssertFalse(fits.hidesTrailing)
    }
}
