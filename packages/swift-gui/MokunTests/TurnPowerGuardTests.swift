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

    private func needsAwake(_ json: String, chatBusy: Bool? = false) async -> Bool {
        await RuntimeBusyProbe.needsAwake(activityJSON: Data(json.utf8)) { chatBusy }
    }

    func testARunOrADownloadKeepsTheMacAwake() async {
        let cases: [(json: String, chatBusy: Bool?, awake: Bool)] = [
            (#"{"busy":true,"downloading":false}"#, false, true),
            (#"{"busy":false,"downloading":true}"#, false, true),
            (#"{"busy":false,"downloading":false}"#, false, false),
            ("{}", false, false),
            (#"{"busy":true,"downloading":false,"work":"waiting"}"#, false, true),
            (#"{"busy":true,"downloading":false,"work":"idle"}"#, false, true),
            (#"{"busy":true,"downloading":false,"work":"working"}"#, true, true),
            (#"{"busy":true,"downloading":false,"work":"working"}"#, nil, true),
            (#"{"busy":true,"downloading":true,"work":"working"}"#, false, true),
        ]
        for (json, chatBusy, expected) in cases {
            let awake = await needsAwake(json, chatBusy: chatBusy)
            XCTAssertEqual(awake, expected, "\(json) chatBusy: \(String(describing: chatBusy))")
        }
    }

    func testARuntimesTasksAnswerDecidesWithoutReadingTheChats() async {
        let cases: [(json: String, awake: Bool)] = [
            (#"{"busy":true,"tasks":false,"downloading":false,"work":"working"}"#, false),
            (#"{"busy":true,"tasks":true,"downloading":false,"work":"working"}"#, true),
            (#"{"busy":true,"tasks":true,"downloading":false,"work":"waiting"}"#, true),
            (#"{"busy":true,"tasks":false,"downloading":true,"work":"working"}"#, true),
        ]
        for (json, expected) in cases {
            let awake = await RuntimeBusyProbe.needsAwake(activityJSON: Data(json.utf8)) {
                XCTFail("the chat rows are not read: \(json)")
                return true
            }
            XCTAssertEqual(awake, expected, json)
        }
    }

    func testABackgroundPassAloneLetsTheMacSleep() async {
        let awake = await needsAwake(#"{"busy":true,"downloading":false,"work":"working"}"#)
        XCTAssertFalse(awake)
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
        XCTAssertFalse(state.busy, "the work itself is over while the assertion still holds")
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
