import XCTest
@testable import Mokun

@MainActor
final class ServicesLivenessTests: XCTestCase {
    func testReconnectDelayDoublesUpToTheCap() {
        XCTAssertEqual(MokunAPIService.reconnectDelay(attempt: 1, jitter: 0), 1)
        XCTAssertEqual(MokunAPIService.reconnectDelay(attempt: 3, jitter: 0), 4)
        XCTAssertEqual(MokunAPIService.reconnectDelay(attempt: 40, jitter: 0), MokunAPIService.reconnectMaxDelay)
        XCTAssertEqual(MokunAPIService.reconnectDelay(attempt: 1, jitter: 0.25), 1.25)
    }

    func testDisconnectStopsTheSocketAndTheGate() {
        let service = MokunAPIService.shared
        service.beginOptimisticSwitch(to: "s-next")
        service.disconnect()
        XCTAssertNil(service.webSocketTask)
        XCTAssertFalse(service.isConnected)
        XCTAssertNil(service.pendingSwitchSessionId)
        XCTAssertNil(service.reconnectTask)
    }
}
