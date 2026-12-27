import XCTest
@testable import Mokun

final class RuntimeLeaseReapTests: XCTestCase {
    private let now: Double = 1_000_000

    func testYieldLiveWhenHeartbeatFresh() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now - 10_000),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .yieldLive)
    }

    func testReapWhenHeartbeatStale() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now - 60_000),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .reap)
    }

    func testPidReusedWhenStartTimeDiffers() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now, pidStartTime: "Mon A"),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in true },
            readStart: { _ in "Mon B" }
        )
        XCTAssertEqual(decision, .pidReused)
    }

    func testRemoveStaleWhenDead() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 7, heartbeatAt: now),
            nowMs: now,
            selfPid: 1,
            isAlive: { _ in false },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .removeStale)
    }

    func testSkipSelf() {
        let decision = RuntimeLeaseReap.decide(
            lease: RuntimeLeaseSnapshot(pid: 42),
            nowMs: now,
            selfPid: 42,
            isAlive: { _ in true },
            readStart: { _ in nil }
        )
        XCTAssertEqual(decision, .skipSelf)
    }
}

final class RuntimeIdentityTests: XCTestCase {
    func testProtocolMismatchBlocksConnect() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "app",
            health: RuntimeHealthPayload(ok: true, buildHash: "app", protocolVersion: 9)
        )
        XCTAssertEqual(mismatch, .protocolVersion(expected: 1, actual: 9))
        XCTAssertTrue(mismatch?.blocksConnect == true)
    }

    func testBuildHashMismatchWarnsOnly() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "aaaa",
            health: RuntimeHealthPayload(ok: true, buildHash: "bbbb", protocolVersion: 1)
        )
        XCTAssertEqual(mismatch, .buildHash(app: "aaaa", runtime: "bbbb"))
        XCTAssertFalse(mismatch?.blocksConnect == true)
    }

    func testMatchingIdentityIsNil() {
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: "same",
            health: RuntimeHealthPayload(ok: true, buildHash: "same", protocolVersion: 1)
        )
        XCTAssertNil(mismatch)
    }
}

final class RuntimeInertBootTests: XCTestCase {
    @MainActor
    func testKillStaleProcessesIsNoOpWhenInert() {
        let manager = RuntimeManager()
        // Must not throw or attempt to reap when inert is forced true.
        manager.killStaleProcesses(isInert: true)
        XCTAssertNil(manager.port)
    }
}
