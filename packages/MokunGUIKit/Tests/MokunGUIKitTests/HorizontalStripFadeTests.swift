import XCTest
@testable import MokunGUIKit

final class HorizontalStripFadeTests: XCTestCase {
    private let strip = HorizontalStripExtent(offset: 100, contentWidth: 900, visibleWidth: 600)

    func testWheelDownScrollsTowardTheTrailingEdge() {
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: -1, precise: false), 100 + HorizontalStripExtent.lineStep)
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: 20, precise: true), 80)
    }

    func testOffsetClampsToTheScrollableRange() {
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: -50, precise: false), 300)
        XCTAssertEqual(strip.offset(wheelDeltaX: 0, deltaY: 50, precise: false), 0)
    }

    func testEdgesAndHorizontalGesturesPassThroughToThePage() {
        let atEnd = HorizontalStripExtent(offset: 300, contentWidth: 900, visibleWidth: 600)
        XCTAssertNil(atEnd.offset(wheelDeltaX: 0, deltaY: -1, precise: false))
        XCTAssertNil(strip.offset(wheelDeltaX: 8, deltaY: 2, precise: true))
        let fits = HorizontalStripExtent(offset: 0, contentWidth: 500, visibleWidth: 600)
        XCTAssertNil(fits.offset(wheelDeltaX: 0, deltaY: -1, precise: false))
    }

    func testFadesOnlyTheEdgesWithHiddenContent() {
        XCTAssertTrue(strip.hidesLeading)
        XCTAssertTrue(strip.hidesTrailing)
        let start = HorizontalStripExtent(offset: 0, contentWidth: 900, visibleWidth: 600)
        XCTAssertFalse(start.hidesLeading)
        XCTAssertTrue(start.hidesTrailing)
        let fits = HorizontalStripExtent(offset: 0, contentWidth: 500, visibleWidth: 600)
        XCTAssertFalse(fits.hidesLeading)
        XCTAssertFalse(fits.hidesTrailing)
    }
}
