import XCTest
@testable import Mokun

@MainActor
final class ServicesSwitchGateTests: XCTestCase {
    override func tearDown() async throws {
        let service = MokunAPIService.shared
        service.settleOptimisticSwitch()
        service.currentState = nil
        try await super.tearDown()
    }

    private func fixtureState(sessionId: String) throws -> AgentState {
        var state = try JSONDecoder().decode(AgentState.self, from: PreviewFixtures.data(named: "state"))
        state.sessionId = sessionId
        return state
    }

    func testAnOrdinaryFetchDoesNotClobberAPendingSwitch() throws {
        let service = MokunAPIService.shared
        service.currentState = try fixtureState(sessionId: "s1")
        service.beginOptimisticSwitch(to: "s2")

        service.applyFetchedState(try fixtureState(sessionId: "s1"), resolvingSwitch: false)

        XCTAssertEqual(service.pendingSwitchSessionId, "s2")
    }

    func testAResyncFetchSettlesAPendingSwitchWithTheRuntimesState() throws {
        let service = MokunAPIService.shared
        service.currentState = try fixtureState(sessionId: "s1")
        service.beginOptimisticSwitch(to: "s2")

        service.applyFetchedState(try fixtureState(sessionId: "s2"), resolvingSwitch: true)

        XCTAssertNil(service.pendingSwitchSessionId)
        XCTAssertNil(service.switchWatchdog)
        XCTAssertEqual(service.currentState?.sessionId, "s2")
    }

    func testADroppedFullFrameCountsTowardTheRollbackRefetch() throws {
        let service = MokunAPIService.shared
        service.currentState = try fixtureState(sessionId: "s1")
        service.beginOptimisticSwitch(to: "s2")

        XCTAssertEqual(service.gateFullState(sessionId: "s1"), .drop)
        XCTAssertEqual(service.droppedPatchesWhilePending, 1)
    }
}
