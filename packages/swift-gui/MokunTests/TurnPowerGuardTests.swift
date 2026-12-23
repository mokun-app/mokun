import XCTest
@testable import Mokun

@MainActor
final class TurnPowerGuardTests: XCTestCase {
    private final class FakeHolder: PowerAssertionHolder {
        var acquired = 0
        var released = 0
        func acquire(reason: String) { acquired += 1 }
        func release() { released += 1 }
    }

    private let t0 = Date(timeIntervalSince1970: 1_000)

    func testAcquiresOnceWhileBusy() {
        var state = TurnPowerState()
        XCTAssertEqual(state.observe(busy: true, now: t0), .acquire)
        XCTAssertNil(state.observe(busy: true, now: t0.addingTimeInterval(5)))
    }

    func testARunOrADownloadKeepsTheMacAwake() {
        let needs = { (json: String) in RuntimeBusyProbe.needsAwake(activityJSON: Data(json.utf8)) }
        XCTAssertTrue(needs(#"{"busy":true,"downloading":false}"#))
        XCTAssertTrue(needs(#"{"busy":false,"downloading":true}"#))
        XCTAssertFalse(needs(#"{"busy":false,"downloading":false}"#))
        XCTAssertFalse(needs("{}"))
    }

    func testIdleNeverAcquires() {
        var state = TurnPowerState()
        XCTAssertNil(state.observe(busy: false, now: t0))
        XCTAssertFalse(state.holding)
    }

    func testReleasesOnlyAfterGrace() {
        var state = TurnPowerState()
        _ = state.observe(busy: true, now: t0)
        XCTAssertNil(state.observe(busy: false, now: t0.addingTimeInterval(TurnPowerState.releaseGrace - 1)))
        XCTAssertEqual(state.observe(busy: false, now: t0.addingTimeInterval(TurnPowerState.releaseGrace)), .release)
        XCTAssertFalse(state.holding)
    }

    func testNextTurnWithinGraceKeepsTheAssertion() {
        var state = TurnPowerState()
        _ = state.observe(busy: true, now: t0)
        XCTAssertNil(state.observe(busy: false, now: t0.addingTimeInterval(10)))
        XCTAssertNil(state.observe(busy: true, now: t0.addingTimeInterval(12)))
        XCTAssertNil(state.observe(busy: false, now: t0.addingTimeInterval(12 + TurnPowerState.releaseGrace - 1)))
        XCTAssertEqual(state.observe(busy: false, now: t0.addingTimeInterval(12 + TurnPowerState.releaseGrace)), .release)
    }

    func testShutDownReleasesAtOnce() {
        var state = TurnPowerState()
        XCTAssertNil(state.shutDown())
        _ = state.observe(busy: true, now: t0)
        XCTAssertEqual(state.shutDown(), .release)
        XCTAssertNil(state.shutDown())
    }

    func testMonitorDrivesHolder() {
        let holder = FakeHolder()
        let monitor = TurnPowerMonitor(holder: holder)
        monitor.apply(busy: true, now: t0)
        monitor.apply(busy: true, now: t0.addingTimeInterval(5))
        XCTAssertEqual(holder.acquired, 1)
        monitor.shutDown()
        XCTAssertEqual(holder.released, 1)
        XCTAssertFalse(monitor.isHolding)
    }
}
