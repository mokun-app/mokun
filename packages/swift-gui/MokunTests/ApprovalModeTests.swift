import XCTest
@testable import Mokun

private func fixtureObject() throws -> [String: Any] {
    try XCTUnwrap(
        JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
    )
}

private func decodeState(_ object: [String: Any]) throws -> AgentState {
    try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: object))
}

private func message(_ id: String, role: String, text: String, order: Int) -> [String: Any] {
    ["id": id, "order": order, "role": role, "text": text, "createdAt": 1_700_000_000]
}

final class ApprovalModeDecodeTests: XCTestCase {
    func testShiftTabVisitsEveryModeOnce() {
        var round = [ApprovalMode.acceptEdits]
        while round.count < ApprovalMode.allCases.count { round.append(round[round.count - 1].next) }
        XCTAssertEqual(round, [.acceptEdits, .plan, .ask, .fullAuto])
        XCTAssertEqual(ApprovalMode.fullAuto.next, .acceptEdits)
    }

    func testFixtureCarriesTheRuntimeDefault() throws {
        XCTAssertEqual(try decodeState(try fixtureObject()).approvalMode, .acceptEdits)
    }

    func testEachWireValueDecodes() throws {
        var object = try fixtureObject()
        let expected: [String: ApprovalMode] = [
            "ask": .ask,
            "accept-edits": .acceptEdits,
            "full-auto": .fullAuto,
            "plan": .plan
        ]
        for (wire, mode) in expected {
            object["approvalMode"] = wire
            XCTAssertEqual(try decodeState(object).approvalMode, mode, wire)
        }
        XCTAssertEqual(Set(expected.values), Set(ApprovalMode.allCases))
    }

    func testMissingNullAndUnknownFallBackToAcceptEdits() throws {
        var object = try fixtureObject()
        object.removeValue(forKey: "approvalMode")
        XCTAssertEqual(try decodeState(object).approvalMode, .acceptEdits)

        object["approvalMode"] = NSNull()
        XCTAssertEqual(try decodeState(object).approvalMode, .acceptEdits)

        object["approvalMode"] = "yolo"
        XCTAssertEqual(try decodeState(object).approvalMode, .acceptEdits)

        // A wrong wire type must not drop the whole snapshot either.
        object["approvalMode"] = 3
        XCTAssertEqual(try decodeState(object).approvalMode, .acceptEdits)
    }

    func testRawValuesMatchTheRuntimeContract() {
        XCTAssertEqual(ApprovalMode.allCases.map(\.rawValue), ["ask", "accept-edits", "full-auto", "plan"])
        XCTAssertEqual(ApprovalMode.decode(nil), .acceptEdits)
    }
}

final class PlanApprovalMessageTests: XCTestCase {
    private func decodeMessage(_ object: [String: Any]) throws -> StoreMessage {
        let data = try JSONSerialization.data(withJSONObject: object)
        return try JSONDecoder().decode(StoreMessage.self, from: data)
    }

    func testDecodesTheRuntimeMarker() throws {
        let marked = try decodeMessage([
            "id": "a1", "order": 1, "role": "assistant", "text": "Plan: split it", "createdAt": 1,
            "planApproval": true
        ])
        XCTAssertEqual(marked.planApproval, true)
    }

    func testOlderTranscriptsDecodeWithoutTheMarker() throws {
        let plain = try decodeMessage([
            "id": "a1", "order": 1, "role": "assistant", "text": "Done", "createdAt": 1
        ])
        XCTAssertNil(plain.planApproval)
    }
}

final class PlanApprovalVisibilityTests: XCTestCase {
    private func message(_ id: String, marked: Bool) throws -> StoreMessage {
        var object: [String: Any] = [
            "id": id, "order": 1, "role": "assistant", "text": "Plan", "createdAt": 1
        ]
        if marked { object["planApproval"] = true }
        return try JSONDecoder().decode(StoreMessage.self, from: JSONSerialization.data(withJSONObject: object))
    }

    func testOnlyTheNewestMarkedTurnInPlanModeIsAnswerable() throws {
        let messages = [try message("a", marked: true), try message("b", marked: false), try message("c", marked: true)]
        XCTAssertTrue(PlanApprovalVisibility.isAnswerable(messageId: "c", in: messages, approvalMode: .plan))
        XCTAssertFalse(PlanApprovalVisibility.isAnswerable(messageId: "a", in: messages, approvalMode: .plan))
        XCTAssertFalse(PlanApprovalVisibility.isAnswerable(messageId: "b", in: messages, approvalMode: .plan))
    }

    func testNoCardOutsidePlanMode() throws {
        let messages = [try message("a", marked: true)]
        for mode in ApprovalMode.allCases where mode != .plan {
            XCTAssertFalse(PlanApprovalVisibility.isAnswerable(messageId: "a", in: messages, approvalMode: mode))
        }
    }
}

@MainActor
private final class FakeApprovalClient: MokunAPIClient {
    var currentState: AgentState?
    var isConnected = true
    var modeResult = MokunAPIService.SetApprovalModeResult(success: true, reason: nil)
    private(set) var calls: [String] = []
    private(set) var modeSessionIds: [String?] = []

    func cancelGeneration() async throws -> Bool { true }
    func regenerateResponse(userMessageId: String, assistantMessageId: String) async throws -> Bool { true }
    func editUserMessage(
        messageId: String, text: String, attachments: [String]?, commandHint: ComposerCommandHint?,
        chatMcpServers: [String]?, keepOriginalAttachments: Bool, goal: Bool, sessionId: String?
    ) async throws -> MokunAPIService.SendMessageResult {
        MokunAPIService.SendMessageResult(success: true, queued: false)
    }
    func clearComposerQueue(id: String?) async throws -> Bool { true }
    func updateComposerQueue(id: String?, text: String) async throws -> Bool { true }
    func holdQueuedMessage(id: String) -> @MainActor () -> Void { {} }
    func steerComposerQueue(id: String) async throws -> MokunAPIService.SteerComposerQueueResult {
        MokunAPIService.SteerComposerQueueResult(success: true, reason: nil)
    }
    func setApprovalMode(
        _ mode: ApprovalMode, sessionId: String?
    ) async throws -> MokunAPIService.SetApprovalModeResult {
        calls.append("mode:\(mode.rawValue)")
        modeSessionIds.append(sessionId)
        return modeResult
    }
}

@MainActor
final class ApprovalModeViewModelTests: XCTestCase {
    func testSelectShowsThePickUntilTheRuntimeConfirmsIt() async {
        let model = ApprovalModeViewModel()
        let client = FakeApprovalClient()

        let error = await model.select(.fullAuto, runtime: .acceptEdits, client: client, sessionId: "s1")
        XCTAssertNil(error)
        XCTAssertEqual(client.calls, ["mode:full-auto"])
        XCTAssertEqual(client.modeSessionIds, ["s1"])
        XCTAssertEqual(model.displayedMode(runtime: .acceptEdits), .fullAuto)

        model.reconcile(runtime: .fullAuto)
        XCTAssertNil(model.pendingMode)
    }

    func testRefusedSelectRevertsAndReportsTheReason() async {
        let model = ApprovalModeViewModel()
        let client = FakeApprovalClient()
        client.modeResult = .init(success: false, reason: "unknown mode")

        let error = await model.select(.plan, runtime: .acceptEdits, client: client, sessionId: nil)
        XCTAssertEqual(error, "Could not change the approval mode — unknown mode")
        XCTAssertEqual(model.displayedMode(runtime: .acceptEdits), .acceptEdits)
    }

    func testSelectingTheCurrentModeSendsNothing() async {
        let model = ApprovalModeViewModel()
        let client = FakeApprovalClient()
        _ = await model.select(.plan, runtime: .plan, client: client, sessionId: nil)
        XCTAssertTrue(client.calls.isEmpty)
    }
}
