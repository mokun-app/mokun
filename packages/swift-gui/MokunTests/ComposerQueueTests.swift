import XCTest
@testable import Mokun

private struct QueueEnvelope: Decodable {
    let composerQueue: [ComposerQueueItem]

    enum CodingKeys: String, CodingKey { case composerQueue }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        composerQueue = ComposerQueueItem.decodeQueue(from: c, forKey: .composerQueue)
    }
}

private func decodeQueue(_ json: String) throws -> [ComposerQueueItem] {
    try JSONDecoder().decode(QueueEnvelope.self, from: Data(json.utf8)).composerQueue
}

final class ComposerQueueDecodeTests: XCTestCase {
    func testDecodesArrayInFifoOrder() throws {
        let queue = try decodeQueue("""
        {"composerQueue": [
          {"id": "a", "text": "first", "queuedAt": 1, "commandHint": {"kind": "x"}},
          {"id": "b", "text": "second", "queuedAt": 2, "steer": true,
           "imageAttachmentIds": ["img1"], "goal": true}
        ]}
        """)
        XCTAssertEqual(queue.map(\.id), ["a", "b"])
        XCTAssertEqual(queue[0].text, "first")
        XCTAssertNil(queue[0].steer)
        XCTAssertEqual(queue[1].steer, true)
        XCTAssertTrue(queue[1].hasAttachments)
        XCTAssertEqual(queue[1].goal, true)
    }

    func testDecodesEmptyArray() throws {
        XCTAssertEqual(try decodeQueue(#"{"composerQueue": []}"#), [])
    }

    func testLegacyNullAndMissingDecodeToEmpty() throws {
        XCTAssertEqual(try decodeQueue(#"{"composerQueue": null}"#), [])
        XCTAssertEqual(try decodeQueue("{}"), [])
    }

    func testLegacySingleObjectDecodesToOneItem() throws {
        let queue = try decodeQueue(#"{"composerQueue": {"text": "old shape", "queuedAt": 42}}"#)
        XCTAssertEqual(queue.count, 1)
        XCTAssertEqual(queue[0].text, "old shape")
        XCTAssertEqual(queue[0].id, "legacy-42")
    }

    func testSteerableDecodesAndDefaultsToTrueWhenAbsent() throws {
        let queue = try decodeQueue("""
        {"composerQueue": [
          {"id": "a", "text": "yes", "steerable": true},
          {"id": "b", "text": "no", "steerable": false},
          {"id": "c", "text": "old runtime"}
        ]}
        """)
        XCTAssertEqual(queue.map(\.steerable), [true, false, true])
        XCTAssertEqual(queue.map(\.steerBlockedReason), [nil, nil, nil])
    }

    func testSteerBlockedReasonDecodes() throws {
        let queue = try decodeQueue("""
        {"composerQueue": [
          {"id": "a", "text": "x", "steerable": true, "steerBlockedReason": "Blocked by policy hook"},
          {"id": "b", "text": "y", "steerBlockedReason": "   "}
        ]}
        """)
        XCTAssertEqual(queue[0].steerBlockedReason, "Blocked by policy hook")
        XCTAssertNil(queue[1].steerBlockedReason, "blank reason renders nothing")
    }

    func testFullAgentStateDecodesQueueArrayAndLegacyObject() throws {
        var object = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        let fixture = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: object))
        XCTAssertEqual(fixture.composerQueue.map(\.id), ["cq_preview_1"])

        object["composerQueue"] = ["text": "legacy", "queuedAt": 7]
        let legacy = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: object))
        XCTAssertEqual(legacy.composerQueue.map(\.text), ["legacy"])

        object["composerQueue"] = NSNull()
        let cleared = try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: object))
        XCTAssertEqual(cleared.composerQueue, [])
    }
}

final class ComposerQueueRowPresentationTests: XCTestCase {
    func testTextOnlyItemCanSteerAndEdit() {
        let row = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(id: "a", text: "  hello  "),
            locallySteering: false
        )
        XCTAssertTrue(row.canSteer)
        XCTAssertTrue(row.canEdit)
        XCTAssertFalse(row.isSteering)
        XCTAssertEqual(row.displayText, "hello")
    }

    func testWaitingItemSaysWhenItIsRead() {
        let row = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(id: "a", text: "x", steer: true),
            locallySteering: false
        )
        XCTAssertEqual(row.steerHelp, "Received. Mokun reads it when the current step is done.")
    }

    func testNarrowQueueShowsSteerAsAnIcon() {
        XCTAssertTrue(ComposerQueueRowLayout.iconOnlySteer(width: 340))
        XCTAssertFalse(ComposerQueueRowLayout.iconOnlySteer(width: ComposerQueueRowLayout.labelledMinWidth))
        XCTAssertFalse(ComposerQueueRowLayout.iconOnlySteer(width: 0), "not measured yet")
    }

    func testNonSteerableItemCannotSteer() {
        let row = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(
                id: "a", text: "", imageAttachmentIds: ["i"], documentAttachmentIds: ["d"], steerable: false
            ),
            locallySteering: false
        )
        XCTAssertFalse(row.canSteer)
        XCTAssertTrue(row.canEdit)
        XCTAssertEqual(row.attachmentCount, 2)
        XCTAssertEqual(row.displayText, "(attachment)")
        XCTAssertEqual(row.steerHelp, "Runs after the current task")
    }

    func testSteerAvailabilityIsTheRuntimeFlagNotAClientRule() {
        // Attachments alone no longer decide it — the runtime's `steerable` does.
        let row = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(id: "a", text: "x", imageAttachmentIds: ["i"], steerable: true),
            locallySteering: false
        )
        XCTAssertTrue(row.canSteer)
    }

    func testSteerBlockedReasonReachesTheRowUntilSteering() {
        let item = ComposerQueueItem(id: "a", text: "x", steerBlockedReason: "Hook said no")
        XCTAssertEqual(
            ComposerQueueRowPresentation.make(item: item, locallySteering: false).steerBlockedReason,
            "Hook said no"
        )
        XCTAssertNil(ComposerQueueRowPresentation.make(item: item, locallySteering: true).steerBlockedReason)
    }

    func testSteeringItemFromRuntimeOrLocalMarkIsLocked() {
        let runtime = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(id: "a", text: "x", steer: true),
            locallySteering: false
        )
        let local = ComposerQueueRowPresentation.make(
            item: ComposerQueueItem(id: "a", text: "x"),
            locallySteering: true
        )
        for row in [runtime, local] {
            XCTAssertTrue(row.isSteering)
            XCTAssertFalse(row.canSteer)
            XCTAssertFalse(row.canEdit)
        }
    }

    func testRowsKeepFifoAndHideOptimisticRemovals() {
        let queue = [
            ComposerQueueItem(id: "a", text: "1"),
            ComposerQueueItem(id: "b", text: "2"),
            ComposerQueueItem(id: "c", text: "3")
        ]
        let rows = ComposerQueueRowPresentation.rows(queue: queue, hiddenIds: ["b"], steeringIds: ["c"])
        XCTAssertEqual(rows.map(\.id), ["a", "c"])
        XCTAssertEqual(rows.map(\.isSteering), [false, true])
    }

    func testSteerFailureCopy() {
        XCTAssertTrue(
            ComposerQueueRowPresentation.steerFailureMessage(reason: "attachments_after_run").contains("attachments")
        )
        XCTAssertTrue(
            ComposerQueueRowPresentation.steerFailureMessage(reason: "not_found").contains("left the queue")
        )
        XCTAssertFalse(ComposerQueueRowPresentation.steerFailureMessage(reason: nil).isEmpty)
        let generic = ComposerQueueRowPresentation.steerFailureMessage(reason: nil)
        for reason in ["command_after_run", "goal_after_run", "mcp_servers_after_run"] {
            let message = ComposerQueueRowPresentation.steerFailureMessage(reason: reason)
            XCTAssertNotEqual(message, generic, reason)
            XCTAssertTrue(message.contains("after the current task"), reason)
        }
    }
}

@MainActor
final class ComposerQueuePatchPlaneTests: XCTestCase {
    private func fixtureState() throws -> AgentState {
        try JSONDecoder().decode(AgentState.self, from: PreviewFixtures.data(named: "state"))
    }

    func testComposerQueueIsPatchable() {
        XCTAssertTrue(AgentStatePatchPlane.patchableKeys.contains("composerQueue"))
    }

    func testPatchReplacesQueueWithLenientDecode() throws {
        let state = try fixtureState()
        XCTAssertEqual(state.composerQueue.map(\.id), ["cq_preview_1"])

        let patch: [String: Any] = ["composerQueue": [
            ["id": "q1", "text": "a", "steerable": false],
            ["id": "q2", "text": "b", "steerBlockedReason": "Blocked by hook"]
        ]]
        let next = AgentStatePatchPlane.apply(patch, to: state)
        XCTAssertEqual(next.composerQueue.map(\.id), ["q1", "q2"])
        XCTAssertEqual(next.composerQueue.map(\.steerable), [false, true])
        XCTAssertEqual(next.composerQueue[1].steerBlockedReason, "Blocked by hook")
        XCTAssertEqual(next.sessionId, state.sessionId, "untouched fields carry over")

        let predecoded = AgentStatePatchPlane.apply(AgentStatePatchPlane.predecoded(patch), to: state)
        XCTAssertEqual(predecoded.composerQueue, next.composerQueue)

        let legacy = AgentStatePatchPlane.apply(["composerQueue": ["text": "old", "queuedAt": 3]], to: next)
        XCTAssertEqual(legacy.composerQueue.map(\.id), ["legacy-3"])

        XCTAssertEqual(AgentStatePatchPlane.apply(["composerQueue": NSNull()], to: next).composerQueue, [])
        XCTAssertEqual(AgentStatePatchPlane.apply(["composerQueue": []], to: next).composerQueue, [])
        XCTAssertEqual(
            AgentStatePatchPlane.apply(["generating": true], to: next).composerQueue.map(\.id),
            ["q1", "q2"], "absent key leaves the queue"
        )
    }
}

@MainActor
private final class FakeQueueClient: MokunAPIClient {
    var currentState: AgentState?
    var isConnected = true
    var steerResult = MokunAPIService.SteerComposerQueueResult(success: true, reason: nil)
    var clearResult = true
    var updateResult = true
    private(set) var steered: [String] = []
    private(set) var cleared: [String?] = []
    private(set) var updated: [(String?, String)] = []

    func cancelGeneration() async throws -> Bool { true }
    func regenerateResponse(userMessageId: String, assistantMessageId: String) async throws -> Bool { true }
    func editUserMessage(
        messageId: String, text: String, attachments: [String]?, commandHint: ComposerCommandHint?,
        chatMcpServers: [String]?, keepOriginalAttachments: Bool, goal: Bool, sessionId: String?
    ) async throws -> MokunAPIService.SendMessageResult {
        MokunAPIService.SendMessageResult(success: true, queued: false)
    }
    func clearComposerQueue(id: String?) async throws -> Bool {
        cleared.append(id)
        return clearResult
    }
    private(set) var held: [String] = []

    func holdQueuedMessage(id: String) -> @MainActor () -> Void {
        held.append(id)
        return { self.held.removeAll { $0 == id } }
    }

    func updateComposerQueue(id: String?, text: String) async throws -> Bool {
        updated.append((id, text))
        return updateResult
    }
    func steerComposerQueue(id: String) async throws -> MokunAPIService.SteerComposerQueueResult {
        steered.append(id)
        return steerResult
    }
    func setApprovalMode(
        _ mode: ApprovalMode, sessionId: String?
    ) async throws -> MokunAPIService.SetApprovalModeResult {
        MokunAPIService.SetApprovalModeResult(success: true, reason: nil)
    }
}

@MainActor
final class ComposerQueueViewModelTests: XCTestCase {
    func testAnsweredSteerLeavesTheRowToTheRuntime() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        let queue = [ComposerQueueItem(id: "a", text: "go left")]

        let error = await model.steer("a", client: client)
        XCTAssertNil(error)
        XCTAssertEqual(client.steered, ["a"])
        let taken = [ComposerQueueItem(id: "a", text: "go left", steer: true)]
        XCTAssertEqual(model.rows(for: taken).first?.isSteering, true)
        // A Stop took it back: the message waits and can be sent again.
        XCTAssertEqual(model.rows(for: queue).first?.canSteer, true)
    }

    func testRefusedSteerRestoresRowAndReportsReason() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        client.steerResult = .init(success: false, reason: "attachments_after_run")

        let error = await model.steer("a", client: client)
        XCTAssertNotNil(error)
        XCTAssertTrue(model.pendingSteerIds.isEmpty)
    }

    func testRemoveHidesOptimisticallyAndRestoresOnFailure() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        let queue = [ComposerQueueItem(id: "a", text: "1"), ComposerQueueItem(id: "b", text: "2")]

        _ = await model.remove("a", client: client)
        XCTAssertEqual(client.cleared, ["a"])
        XCTAssertEqual(model.rows(for: queue).map(\.id), ["b"])

        client.clearResult = false
        let error = await model.remove("b", client: client)
        XCTAssertNotNil(error)
        XCTAssertEqual(model.rows(for: queue).map(\.id), ["b"])
    }

    func testEditCommitsToTheItemId() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        model.beginEdit(ComposerQueueItem(id: "b", text: "old"), client: client)
        XCTAssertEqual(model.editingId, "b")
        model.editDraft = "new"

        _ = await model.commitEdit(client: client)
        XCTAssertEqual(client.updated.first?.0, "b")
        XCTAssertEqual(client.updated.first?.1, "new")
        XCTAssertNil(model.editingId)
    }

    func testFailedEditKeepsTheUsersText() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        client.updateResult = false
        model.beginEdit(ComposerQueueItem(id: "b", text: "old"), client: client)
        model.editDraft = "reworded draft"

        let error = await model.commitEdit(client: client)

        XCTAssertNotNil(error)
        XCTAssertEqual(model.editingId, "b")
        XCTAssertEqual(model.editDraft, "reworded draft")
    }

    func testAMessageIsHeldWhileItsEditIsOpen() async {
        let model = ComposerQueueViewModel()
        let client = FakeQueueClient()
        model.beginEdit(ComposerQueueItem(id: "a", text: "one"), client: client)
        XCTAssertEqual(client.held, ["a"])
        model.beginEdit(ComposerQueueItem(id: "b", text: "two"), client: client)
        XCTAssertEqual(client.held, ["b"])
        _ = await model.commitEdit(client: client)
        XCTAssertEqual(client.held, [])

        model.beginEdit(ComposerQueueItem(id: "c", text: "three"), client: client)
        model.reconcile(with: [])
        XCTAssertEqual(client.held, [])
    }

    func testSteeringItemCannotBeEdited() {
        let model = ComposerQueueViewModel()
        model.beginEdit(ComposerQueueItem(id: "a", text: "x", steer: true), client: FakeQueueClient())
        XCTAssertNil(model.editingId)
    }
}
