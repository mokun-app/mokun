import XCTest
@testable import Mokun

/// Client half of the session-scoped envelope contract (Parallel Sessions
/// L12). The runtime asserts `IPC_SESSION_SCOPED_METHODS` against
/// `contracts/ipc-session-scoped-methods.json`; this asserts the Mac set
/// against the same file, so a method added on one side cannot silently fall
/// back to "the focused chat" on the other.
final class IpcSessionScopedMethodsContractTests: XCTestCase {

    private func contractMethods() throws -> Set<String> {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/ipc-session-scoped-methods.json")

        let data = try Data(contentsOf: root)
        let json = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let methods = try XCTUnwrap(json?["methods"] as? [String])
        return Set(methods)
    }

    func testSessionScopedSetMatchesTheSharedContract() throws {
        let contract = try contractMethods()
        let implemented = IpcActionEnvelope.sessionScopedMethods

        XCTAssertEqual(
            implemented.subtracting(contract), [],
            "the client scopes methods the runtime treats as app-level"
        )
        XCTAssertEqual(
            contract.subtracting(implemented), [],
            "the runtime expects a session id the client never sends — a focus race could misroute these"
        )
    }

    func testScopedMethodCarriesTheSessionId() {
        let body = IpcActionEnvelope.body(
            id: "1", method: "sendMessage", params: ["text": "hi"], sessionId: "chat-a"
        )
        XCTAssertEqual(body["sessionId"] as? String, "chat-a")
        XCTAssertEqual(body["method"] as? String, "sendMessage")
        XCTAssertEqual((body["params"] as? [String: Any])?["text"] as? String, "hi")
    }

    func testAppLevelMethodNeverCarriesASessionId() {
        let body = IpcActionEnvelope.body(
            id: "1", method: "listSessions", params: [:], sessionId: "chat-a"
        )
        XCTAssertNil(body["sessionId"])
    }

    func testMissingOrEmptySessionIdIsOmitted() {
        XCTAssertNil(
            IpcActionEnvelope.body(id: "1", method: "cancel", params: [:], sessionId: nil)["sessionId"]
        )
        XCTAssertNil(
            IpcActionEnvelope.body(id: "1", method: "cancel", params: [:], sessionId: "")["sessionId"]
        )
    }
}

/// Client half of the control-lane contract: Stop / approvals / answers ride
/// their own connection pool (`IpcActionLane`) so they never queue behind slow
/// actions. The runtime asserts `IPC_CONTROL_LANE_METHODS` against the same file.
final class IpcControlLaneContractTests: XCTestCase {

    func testControlLaneMatchesTheSharedContract() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
            .appendingPathComponent("contracts/ipc-control-lane-methods.json")
        let json = try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        let contract = Set(try XCTUnwrap(json?["methods"] as? [String]))
        XCTAssertEqual(IpcActionLane.controlMethods, contract)
    }

    @MainActor
    func testControlMethodsUseTheirOwnSession() {
        let api = MokunAPIService.shared
        XCTAssertTrue(api.actionSession(for: "cancel") === api.controlSession)
        XCTAssertTrue(api.actionSession(for: "resolvePermission") === api.controlSession)
        XCTAssertTrue(api.actionSession(for: "sendMessage") === api.session)
        XCTAssertFalse(api.controlSession === api.session)
    }

    func testOnlyAmbiguousTransportFailuresRetryASend() {
        XCTAssertTrue(MokunAPIService.isRetryableSendFailure(URLError(.timedOut)))
        XCTAssertTrue(MokunAPIService.isRetryableSendFailure(URLError(.networkConnectionLost)))
        XCTAssertFalse(MokunAPIService.isRetryableSendFailure(URLError(.badURL)))
    }
}

/// `sessionActivity` — every live chat's status, runtime-owned.
@MainActor
final class SessionActivityTests: XCTestCase {

    private func stateJSON(sessionActivity: Any?) throws -> Data {
        var object = try XCTUnwrap(
            JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any]
        )
        object["sessionActivity"] = sessionActivity
        return try JSONSerialization.data(withJSONObject: object)
    }

    func testSnapshotDecodesTheActivityMap() throws {
        let data = try stateJSON(sessionActivity: [
            "a": ["status": "running", "generating": true, "phase": "streaming", "pendingPermission": false, "pendingUserInput": false],
            "b": ["status": "failed", "generating": false, "phase": "failed", "pendingPermission": false,
                  "pendingUserInput": false, "error": "Provider unreachable"]
        ])
        let state = try JSONDecoder().decode(AgentState.self, from: data)
        XCTAssertEqual(state.sessionActivity["a"]?.generating, true)
        XCTAssertEqual(state.sessionActivity["a"]?.phase, "streaming")
        XCTAssertEqual(state.sessionActivity["a"]?.status, .running)
        XCTAssertEqual(state.sessionActivity["b"]?.status, .failed)
        XCTAssertEqual(state.sessionActivity["b"]?.error, "Provider unreachable")
    }

    func testOlderRuntimeWithoutTheMapDecodesEmpty() throws {
        let state = try JSONDecoder().decode(AgentState.self, from: stateJSON(sessionActivity: nil))
        XCTAssertTrue(state.sessionActivity.isEmpty)
    }

    func testMalformedMapDoesNotDropTheSnapshot() throws {
        let state = try JSONDecoder().decode(AgentState.self, from: stateJSON(sessionActivity: "nope"))
        XCTAssertTrue(state.sessionActivity.isEmpty)
    }

    func testPatchReplacesTheMap() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.sessionActivity = ["old": SessionActivity(status: .running, generating: true, phase: "streaming")]

        let patch: [String: Any] = [
            "sessionActivity": [
                "new": ["status": "waiting_permission", "generating": false, "phase": "idle", "pendingPermission": true, "pendingUserInput": false]
            ]
        ]
        let patched = AgentStatePatchPlane.apply(patch, to: state)
        XCTAssertNil(patched.sessionActivity["old"], "the map is the whole set of live chats, not a merge")
        XCTAssertEqual(patched.sessionActivity["new"]?.pendingPermission, true)

        let prepared = AgentStatePatchPlane.predecoded(patch)
        XCTAssertTrue(prepared["sessionActivity"] is [String: SessionActivity])
        XCTAssertEqual(
            AgentStatePatchPlane.apply(prepared, to: state).sessionActivity,
            patched.sessionActivity
        )
        XCTAssertFalse(AgentStatePatchPlane.isStreamingOnly(patch))
    }

    func testNullPatchClearsTheMap() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.sessionActivity = ["a": SessionActivity(status: .running, generating: true)]
        XCTAssertTrue(AgentStatePatchPlane.apply(["sessionActivity": NSNull()], to: state).sessionActivity.isEmpty)
    }

    // MARK: - Sidebar status

    func testRowStatusRendersTheActivity() {
        XCTAssertEqual(SessionRowStatus(nil), .idle, "a chat missing from the map is idle")
        XCTAssertEqual(SessionRowStatus(SessionActivity()), .idle)
        XCTAssertEqual(SessionRowStatus(SessionActivity(status: .running, generating: true, phase: "streaming")), .running)
        XCTAssertEqual(
            SessionRowStatus(SessionActivity(status: .waitingPermission, generating: true, pendingPermission: true)),
            .needsApproval,
            "a parked approval outranks the spinner"
        )
        XCTAssertEqual(
            SessionRowStatus(SessionActivity(status: .waitingInput, generating: true, pendingUserInput: true)),
            .needsInput
        )
        XCTAssertEqual(
            SessionRowStatus(SessionActivity(status: .failed, phase: "failed", error: "boom")),
            .failed("boom")
        )
        XCTAssertEqual(
            SessionRowStatus(SessionActivity(status: .failed, phase: "failed", error: "  ")),
            .failed(String(localized: "Last run failed")),
            "the runtime keys a failure on the phase, so a blank notice is still a failure"
        )
    }

    func testRowStatusReadsTheRuntimeWordNotTheFlags() {
        // A resubmitted chat still carries its last failure's notice while it runs.
        XCTAssertEqual(
            SessionRowStatus(SessionActivity(status: .running, generating: true, phase: "failed", error: "boom")),
            .running
        )
        XCTAssertEqual(SessionRowStatus(SessionActivity(status: .idle, generating: true)), .idle)
    }

    func testActivityDecodesTheStatusWordAndReadsAnUnknownOneAsIdle() throws {
        let decoder = JSONDecoder()
        let running = try decoder.decode(SessionActivity.self, from: Data(#"{"status":"waiting_input","generating":true}"#.utf8))
        XCTAssertEqual(running.status, .waitingInput)
        let unknown = try decoder.decode(SessionActivity.self, from: Data(#"{"status":"exploded","generating":true}"#.utf8))
        XCTAssertEqual(unknown.status, .idle)
        let absent = try decoder.decode(SessionActivity.self, from: Data(#"{"generating":true}"#.utf8))
        XCTAssertEqual(absent.status, .idle)
    }

    // MARK: - Background ask notifications

    func testBackgroundAskNotifiesAndActivationTargetsThatChat() throws {
        var state = try PreviewFixtures.decodeAgentState()
        let focused = state.sessionId
        state.sessionActivity = [
            focused: SessionActivity(status: .waitingPermission, generating: true, pendingPermission: true),
            "other": SessionActivity(status: .waitingPermission, generating: true, pendingPermission: true)
        ]
        let snapshot = MokunUserNotification.Snapshot.from(state: state)
        XCTAssertEqual(
            snapshot.backgroundAsks,
            ["other": .init(permission: true, userInput: false)],
            "the focused chat's own ask is reported through its pending fields, not twice"
        )

        let actions = MokunUserNotification.actions(
            previous: .init(sessionId: focused),
            next: snapshot,
            appIsActive: false
        )
        XCTAssertTrue(actions.contains(.post(
            id: MokunUserNotification.backgroundPermissionIdentifier("other"),
            title: "Mokun needs you",
            body: "Another chat is waiting for your approval",
            sessionId: "other"
        )))
        XCTAssertEqual(
            MokunUserNotification.actions(previous: snapshot, next: snapshot, appIsActive: false),
            [],
            "an unchanged ask does not notify again"
        )
    }

    func testResolvedBackgroundAskClearsItsNotification() {
        var previous = MokunUserNotification.Snapshot(sessionId: "s1")
        previous.backgroundAsks = ["other": .init(permission: false, userInput: true)]
        let next = MokunUserNotification.Snapshot(sessionId: "s1")
        XCTAssertEqual(
            MokunUserNotification.actions(previous: previous, next: next, appIsActive: true),
            [.clear(ids: [MokunUserNotification.backgroundUserInputIdentifier("other")])]
        )
    }
}
