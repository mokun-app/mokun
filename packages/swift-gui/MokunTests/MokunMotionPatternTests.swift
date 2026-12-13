import XCTest
@testable import Mokun

@MainActor
final class MokunMotionPatternTests: XCTestCase {
    func testAPressedControlShrinksToTheContractScaleAndRestsAtOne() {
        XCTAssertEqual(MokunMotionPattern.pressScale(isPressed: true, reduceMotion: false), MokunMotionTokens.pressScale)
        XCTAssertEqual(MokunMotionPattern.pressScale(isPressed: false, reduceMotion: false), 1)
    }

    func testReduceMotionKeepsOnlyTheFade() {
        XCTAssertEqual(MokunMotionPattern.pressScale(isPressed: true, reduceMotion: true), 1)
        XCTAssertEqual(MokunMotionPattern.appearRise(reduceMotion: true), 0)
        XCTAssertEqual(MokunMotionPattern.appearRise(reduceMotion: false), MokunMotionTokens.appearRise)
        XCTAssertNil(MokunMotionPattern.aliveBreath(reduceMotion: true))
    }

    func testTheBreathIsHalfTheContractPeriodDownToTheContractOpacity() throws {
        let breath = try XCTUnwrap(MokunMotionPattern.aliveBreath(reduceMotion: false))
        XCTAssertEqual(breath.halfPeriod * 2, MokunMotionTokens.aliveBreathPeriod, accuracy: 1e-9)
        XCTAssertEqual(breath.minOpacity, MokunMotionTokens.aliveMinOpacity)
    }

    func testOnlyAMessageJustSentArrives() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertTrue(MokunMotionPattern.isFreshArrival(createdAt: now.addingTimeInterval(-0.4), now: now))
        XCTAssertFalse(MokunMotionPattern.isFreshArrival(createdAt: now.addingTimeInterval(-3600), now: now))
        XCTAssertFalse(MokunMotionPattern.isFreshArrival(createdAt: now.addingTimeInterval(-86_400 * 30), now: now))
    }
}
