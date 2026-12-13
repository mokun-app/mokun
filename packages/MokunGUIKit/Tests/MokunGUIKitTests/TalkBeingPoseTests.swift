import XCTest
@testable import MokunGUIKit

final class TalkBeingPoseTests: XCTestCase {
    private func pose(_ phase: TalkBeingPhase, at t: Double = 1.1, level: Double? = nil, still: Bool = false) -> TalkBeingPose {
        TalkBeingPose.make(phase: phase, time: t, level: level, reduceMotion: still)
    }

    func testEveryPhaseHasALabel() {
        for phase in TalkBeingPhase.allCases { XCTAssertFalse(phase.label.isEmpty) }
    }

    func testListeningBreathesAndRingsExpand() {
        XCTAssertEqual(pose(.listening, at: 0).bodyX, 1, accuracy: 1e-9)
        XCTAssertEqual(pose(.listening, at: 2).bodyX, 1.04, accuracy: 1e-9)
        XCTAssertTrue(pose(.listening, at: 0.5).rings[0].opacity > 0)
        XCTAssertTrue(pose(.thinking).rings.allSatisfy { $0.opacity == 0 })
    }

    func testThinkingTiltsLooksUpAndShowsThoughts() {
        let p = pose(.thinking, at: 0.5)
        XCTAssertTrue(abs(p.tilt) > 0)
        XCTAssertLessThan(p.eyeHeight, pose(.listening).eyeHeight)
        XCTAssertEqual(p.sheen, 1)
        XCTAssertTrue(p.bubbles.contains { $0.opacity > 0 })
        XCTAssertEqual(p.blink, 1, "the pondering eyes do not blink")
    }

    func testSpeakingFollowsTheLevelAndFallsBackToItsOwnRhythm() {
        XCTAssertGreaterThan(pose(.speaking, level: 1).bodyX, pose(.speaking, level: 0).bodyX)
        XCTAssertGreaterThan(pose(.speaking, level: 5).bodyX, 1)
        XCTAssertLessThan(pose(.speaking, level: 5).bodyX, 1.13, "a level above 1 is clamped")
        XCTAssertEqual(pose(.speaking, at: 0.18).bodyX, 1.08, accuracy: 1e-9)
    }

    func testInterruptedIsSmallerWithWideEyes() {
        let p = pose(.interrupted)
        XCTAssertEqual(p.held, 0.86)
        XCTAssertGreaterThan(p.eyeHeight, pose(.listening).eyeHeight)
        XCTAssertEqual(p.bodyX, 1)
    }

    func testReducedMotionHoldsThePoseAndStillReadsAsThinking() {
        for phase in TalkBeingPhase.allCases {
            let a = pose(phase, at: 0.3, level: 0.8, still: true)
            XCTAssertEqual(a, pose(phase, at: 7.7, level: 0.2, still: true), "\(phase) must not move")
            XCTAssertEqual(a.bodyX, 1)
            XCTAssertEqual(a.tilt, 0)
            XCTAssertEqual(a.sheen, 0)
            XCTAssertTrue(a.rings.allSatisfy { $0.opacity == 0 })
        }
        let thinking = pose(.thinking, still: true)
        XCTAssertEqual(thinking.lookX, 7)
        XCTAssertTrue(thinking.bubbles.allSatisfy { $0.opacity == 1 })
    }

    func testMorphStaysACompleteOutline() {
        for t in stride(from: 0.0, to: 9.0, by: 0.7) {
            let r = TalkBeingPose.morph(t, period: 9)
            XCTAssertEqual(r.count, 8)
            XCTAssertEqual(r[0] + r[1], 100, accuracy: 1e-6)
            XCTAssertEqual(r[4] + r[7], 100, accuracy: 1e-6)
        }
    }

    func testPhaseChangeSettlesInsteadOfJumping() {
        let dynamics = TalkBeingDynamics()
        _ = dynamics.pose(phase: .listening, time: 10, level: nil, reduceMotion: false)
        let first = dynamics.pose(phase: .interrupted, time: 10.01, level: nil, reduceMotion: false)
        XCTAssertGreaterThan(first.held, 0.86)
        let settled = dynamics.pose(phase: .interrupted, time: 11, level: nil, reduceMotion: false)
        XCTAssertEqual(settled.held, 0.86, accuracy: 1e-9)
    }
}
