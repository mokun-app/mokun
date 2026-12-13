import XCTest
@testable import MokunGUIKit

final class StateStreamRevisionTests: XCTestCase {
    private let t0 = Date(timeIntervalSince1970: 1_000)

    func testPatchesInStepAdvanceTheRevision() {
        var revision = StateStreamRevision()
        revision.adoptFull(rev: 4)

        let first = StatePatchStamp(rev: 5, baseRev: 4, sessionId: "s1")
        XCTAssertEqual(revision.judge(first, currentSessionId: "s1", now: t0), .apply)
        let second = StatePatchStamp(rev: 6, baseRev: 5, sessionId: "s1")
        XCTAssertEqual(revision.judge(second, currentSessionId: "s1", now: t0), .apply)
        XCTAssertEqual(revision.rev, 6)
    }

    func testAGapDropsPatchesAndAsksOnceUntilAFullFrameArrives() {
        var revision = StateStreamRevision()
        revision.adoptFull(rev: 4)

        // rev 5 never arrived; the next patch is relative to it.
        let gap = StatePatchStamp(rev: 6, baseRev: 5, sessionId: "s1")
        XCTAssertEqual(revision.judge(gap, currentSessionId: "s1", now: t0), .dropAndResync)
        let next = StatePatchStamp(rev: 7, baseRev: 6, sessionId: "s1")
        XCTAssertEqual(revision.judge(next, currentSessionId: "s1", now: t0 + 0.05), .drop)

        // A lost request is repeated after the retry interval.
        XCTAssertEqual(
            revision.judge(next, currentSessionId: "s1", now: t0 + StateStreamRevision.resyncRetryInterval),
            .dropAndResync
        )

        revision.adoptFull(rev: 8)
        let resumed = StatePatchStamp(rev: 9, baseRev: 8, sessionId: "s1")
        XCTAssertEqual(revision.judge(resumed, currentSessionId: "s1", now: t0 + 5), .apply)
    }

    func testAPatchOfAnotherChatIsNotApplied() {
        var revision = StateStreamRevision()
        revision.adoptFull(rev: 2)

        let foreign = StatePatchStamp(rev: 3, baseRev: 2, sessionId: "s2")
        XCTAssertEqual(revision.judge(foreign, currentSessionId: "s1", now: t0), .dropAndResync)
        XCTAssertEqual(revision.rev, 2)
    }

    func testPatchesBeforeAnyVersionedFullFrameAreOutOfStep() {
        var revision = StateStreamRevision()
        let stamp = StatePatchStamp(rev: 3, baseRev: 2, sessionId: "s1")
        XCTAssertEqual(revision.judge(stamp, currentSessionId: "s1", now: t0), .dropAndResync)
    }

    func testARuntimeWithoutRevisionsKeepsApplyingPatches() {
        var revision = StateStreamRevision()
        revision.adoptFull(rev: nil)
        XCTAssertEqual(revision.judge(StatePatchStamp(), currentSessionId: "s1", now: t0), .apply)
    }

    func testStampReadsTheEnvelopeFields() {
        let stamp = StatePatchStamp(envelope: ["type": "statePatch", "rev": 7, "baseRev": 6, "sessionId": "s1"])
        XCTAssertEqual(stamp, StatePatchStamp(rev: 7, baseRev: 6, sessionId: "s1"))
        XCTAssertEqual(StatePatchStamp(envelope: ["type": "statePatch"]), StatePatchStamp())
    }

    func testAnHttpSnapshotOlderThanTheHeldBaselineIsStale() {
        var revision = StateStreamRevision()
        revision.adoptFull(rev: 4)
        XCTAssertEqual(revision.judge(StatePatchStamp(rev: 5, baseRev: 4), currentSessionId: nil, now: t0), .apply)

        XCTAssertTrue(revision.predates(fullRev: 4))
        XCTAssertFalse(revision.predates(fullRev: 5))
        XCTAssertFalse(revision.predates(fullRev: nil))
        // While a resync is owed, any full frame is welcome.
        XCTAssertEqual(revision.judge(StatePatchStamp(rev: 9, baseRev: 8), currentSessionId: nil, now: t0), .dropAndResync)
        XCTAssertFalse(revision.predates(fullRev: 4))
    }
}
