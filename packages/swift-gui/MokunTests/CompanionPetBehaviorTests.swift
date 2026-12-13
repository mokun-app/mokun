import XCTest
@testable import Mokun

final class CompanionPetBehaviorTests: XCTestCase {
    private let start = Date(timeIntervalSinceReferenceDate: 1_000)

    func testUnknownOrMissingWireMoodRests() {
        XCTAssertEqual(CompanionPetMood(wire: nil), .idle)
        XCTAssertEqual(CompanionPetMood(wire: "dancing"), .idle)
        XCTAssertEqual(CompanionPetMood(wire: "writing"), .writing)
    }

    func testBusyRunThatSettlesCelebratesThenRests() {
        var behavior = CompanionPetBehavior(mood: .idle, now: start)
        behavior.observe(.working, at: start)
        behavior.observe(.idle, at: start.addingTimeInterval(5))

        XCTAssertEqual(behavior.pose(at: start.addingTimeInterval(6)), .celebrating)
        let after = start.addingTimeInterval(5 + CompanionPetBehavior.celebrationDuration + 0.1)
        XCTAssertEqual(behavior.pose(at: after), .idle)
    }

    func testQuestionsAndFailuresNeverCelebrate() {
        var behavior = CompanionPetBehavior(mood: .thinking, now: start)
        behavior.observe(.waiting, at: start)
        XCTAssertEqual(behavior.pose(at: start.addingTimeInterval(0.5)), .waiting)
        behavior.observe(.failed, at: start.addingTimeInterval(1))
        behavior.observe(.idle, at: start.addingTimeInterval(2))
        XCTAssertEqual(behavior.pose(at: start.addingTimeInterval(2.5)), .idle)
    }

    func testNewWorkCancelsCelebration() {
        var behavior = CompanionPetBehavior(mood: .writing, now: start)
        behavior.observe(.idle, at: start)
        behavior.observe(.thinking, at: start.addingTimeInterval(0.5))
        XCTAssertEqual(behavior.pose(at: start.addingTimeInterval(1)), .thinking)
    }

    func testDozesOffWhenQuietAndWakesWhenPetted() {
        var behavior = CompanionPetBehavior(mood: .idle, now: start)
        let later = start.addingTimeInterval(CompanionPetBehavior.sleepAfter + 1)
        XCTAssertEqual(behavior.pose(at: later), .sleeping)

        behavior.pat(at: later)
        XCTAssertEqual(behavior.pose(at: later.addingTimeInterval(1)), .idle)
        XCTAssertNotNil(behavior.patProgress(at: later.addingTimeInterval(0.2)))
        XCTAssertNil(behavior.patProgress(at: later.addingTimeInterval(CompanionPetBehavior.patDuration)))
    }

    func testMotionShowsTheMoodsSignatureCues() {
        XCTAssertEqual(CompanionPetMotion.frame(pose: .thinking, time: 0.3).bubble, .dots)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .waiting, time: 0.3).bubble, .question)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .sleeping, time: 0.3).eyes, .closed)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .sleeping, time: 0.3).steamOpacity, 0)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .failed, time: 0.3).eyes, .cross)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .celebrating, time: 0.3, celebrationAge: 0.3).bubble, .heart)
        XCTAssertTrue(CompanionPetMotion.frame(pose: .writing, time: 0.3).sparks)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .idle, time: 1, patProgress: 0.1).eyes, .happy)
    }

    func testReduceMotionFreezesLoopsButKeepsTheFace() {
        let a = CompanionPetMotion.frame(pose: .working, time: 0.2, reduceMotion: true)
        let b = CompanionPetMotion.frame(pose: .working, time: 3.7, reduceMotion: true)
        XCTAssertEqual(a, b)
        XCTAssertEqual(a.offsetY, 0)
        XCTAssertFalse(CompanionPetMotion.frame(pose: .writing, time: 1, reduceMotion: true).sparks)
        XCTAssertEqual(CompanionPetMotion.frame(pose: .waiting, time: 1, reduceMotion: true).bubble, .question)
    }
}
