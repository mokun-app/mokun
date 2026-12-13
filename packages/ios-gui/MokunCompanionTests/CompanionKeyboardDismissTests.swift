import XCTest
@testable import MokunCompanion

/// A downward flick over the composer puts the keyboard away; the slow pull of a selection handle,
/// a sideways stroke or an upward one leaves it up.
@MainActor
final class CompanionKeyboardDismissTests: XCTestCase {
    func testADownwardFlickDismisses() {
        XCTAssertTrue(KeyboardDismiss.isSwipeDown(translation: CGPoint(x: 4, y: 60), velocity: CGPoint(x: 0, y: 900)))
    }

    func testASlowPullKeepsTheKeyboard() {
        XCTAssertFalse(KeyboardDismiss.isSwipeDown(translation: CGPoint(x: 0, y: 60), velocity: CGPoint(x: 0, y: 80)))
    }

    func testAShortSidewaysOrUpwardStrokeKeepsTheKeyboard() {
        XCTAssertFalse(KeyboardDismiss.isSwipeDown(translation: CGPoint(x: 0, y: 10), velocity: CGPoint(x: 0, y: 900)))
        XCTAssertFalse(KeyboardDismiss.isSwipeDown(translation: CGPoint(x: 90, y: 40), velocity: CGPoint(x: 900, y: 500)))
        XCTAssertFalse(KeyboardDismiss.isSwipeDown(translation: CGPoint(x: 0, y: -60), velocity: CGPoint(x: 0, y: -900)))
    }
}
