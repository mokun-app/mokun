import XCTest
@testable import MokunCompanion

/// Parallel sessions on the phone: the envelope names the displayed chat for
/// exactly the runtime's session-scoped methods, and `sessionActivity` (every
/// live chat's status) decodes, patches and drives the list badges.
final class CompanionSessionScopeTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    // MARK: - Envelope

    /// The Swift set mirrors `contracts/ipc-session-scoped-methods.json`; a
    /// method the runtime adds or drops fails here until the phone follows.
    func testScopedMethodSetEqualsTheContract() throws {
        let testsDir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        let contractURL = testsDir
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("contracts/ipc-session-scoped-methods.json")
        struct Contract: Decodable { let methods: [String] }
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: contractURL))
        XCTAssertEqual(contract.methods.count, Set(contract.methods).count, "contract lists a method twice")
        XCTAssertEqual(CompanionAPI.sessionScopedMethods, Set(contract.methods))
    }

    /// The control lane mirrors `contracts/ipc-control-lane-methods.json`.
    func testControlLaneSetEqualsTheContract() throws {
        let contractURL = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("contracts/ipc-control-lane-methods.json")
        struct Contract: Decodable { let methods: [String] }
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: contractURL))
        XCTAssertEqual(CompanionAPI.controlLaneMethods, Set(contract.methods))
    }

    func testSendCarriesItsClientMessageId() {
        let params = CompanionAPI.sendMessageParams(
            text: "hi", attachmentIds: [], chatMcpServers: [], clientMessageId: "send-1"
        )
        XCTAssertEqual(params["clientMessageId"] as? String, "send-1")
    }

    func testScopedMethodCarriesTheDisplayedSession() {
        for method in ["sendMessage", "cancel", "resolvePermission", "resolveUserInput", "attach", "setModel"] {
            let envelope = CompanionAPI.actionEnvelope(method: method, params: [:], sessionId: "chat-b")
            XCTAssertEqual(envelope["sessionId"] as? String, "chat-b", method)
            XCTAssertEqual(envelope["method"] as? String, method)
            XCTAssertFalse((envelope["id"] as? String ?? "").isEmpty)
        }
    }

    func testUnscopedMethodNeverCarriesASession() {
        for method in ["switchSession", "createSession", "deleteSession", "listSessions", "detach", "getSettings"] {
            let envelope = CompanionAPI.actionEnvelope(method: method, params: [:], sessionId: "chat-b")
            XCTAssertNil(envelope["sessionId"], method)
        }
    }

    func testNoDisplayedChatMeansTheFocusedOne() {
        XCTAssertNil(CompanionAPI.actionEnvelope(method: "sendMessage", params: [:])["sessionId"])
        XCTAssertNil(CompanionAPI.actionEnvelope(method: "sendMessage", params: [:], sessionId: "")["sessionId"])
    }

    func testEnvelopeSerializesAsJSON() throws {
        let envelope = CompanionAPI.actionEnvelope(method: "cancel", params: [:], sessionId: "s1")
        let data = try JSONSerialization.data(withJSONObject: envelope)
        let back = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(back["sessionId"] as? String, "s1")
    }

    func testSessionNotOpenReplyIsRecognizedOnlyAsAnError() {
        let notOpen = Data(#"{"id":"r","error":{"code":500,"message":"Error: Session s9 is not open in this runtime"}}"#.utf8)
        XCTAssertTrue(CompanionAPI.isSessionNotOpenReply(notOpen, status: 500))
        XCTAssertFalse(CompanionAPI.isSessionNotOpenReply(notOpen, status: 200))
        let other = Data(#"{"id":"r","error":{"code":500,"message":"Error: Unknown action: x"}}"#.utf8)
        XCTAssertFalse(CompanionAPI.isSessionNotOpenReply(other, status: 500))
        XCTAssertFalse(CompanionAPI.isSessionNotOpenReply(Data("not json".utf8), status: 500))
    }

    // MARK: - Replies

    func testARefusalAnswersNothing() {
        let asleep = Data(#"{"error":"runtime_not_running","projectId":"p1"}"#.utf8)
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: asleep, status: 503))
        XCTAssertNil(CompanionAPI.answer(CompanionState.self, from: asleep, status: 503))

        let failed = Data(#"{"id":"r","error":{"code":500,"message":"boom"}}"#.utf8)
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: failed, status: 500))
        XCTAssertNil(CompanionAPI.answer(CompanionState.self, from: failed, status: 200))
    }

    func testAReplyWithoutAListIsNotAnEmptyList() {
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: Data(#"{"id":"r"}"#.utf8), status: 200))
        XCTAssertEqual(
            CompanionAPI.listedSessions(fromReply: Data(#"{"id":"r","result":{"sessions":[]}}"#.utf8), status: 200)?.count, 0)
    }

    func testAListReplyNamesItsChats() throws {
        let body = #"""
        {"id":"r","result":{"sessions":[
          {"id":"s1","title":"Garden plan","messageCount":2,"updatedAt":1700000000000}
        ]}}
        """#
        let listed = try XCTUnwrap(CompanionAPI.listedSessions(fromReply: Data(body.utf8), status: 200))
        XCTAssertEqual(listed.map(\.id), ["s1"])
    }

    // MARK: - sessionActivity

    private let activityJSON = #"""
    {"sessionId":"a","generating":true,"sessionActivity":{
      "a":{"status":"running","generating":true,"phase":"working","pendingPermission":false,"pendingUserInput":false},
      "b":{"status":"waiting_permission","generating":true,"phase":"awaiting_permission","pendingPermission":true,"pendingUserInput":false},
      "c":{"status":"failed","generating":false,"phase":"failed","pendingPermission":false,"pendingUserInput":false,"error":"Rate limited"}
    }}
    """#

    func testSnapshotDecodesSessionActivity() throws {
        let state = try decode(activityJSON)
        XCTAssertEqual(state.sessionActivity?.count, 3)
        XCTAssertEqual(state.activity(for: "a"), CompanionSessionActivity(status: .running, generating: true, phase: "working"))
        XCTAssertEqual(state.activity(for: "b")?.pendingPermission, true)
        XCTAssertEqual(state.activity(for: "c")?.error, "Rate limited")
        XCTAssertNil(state.activity(for: "idle-and-not-loaded"))
    }

    func testPatchReplacesTheWholeMapAndKeepsItWhenAbsent() throws {
        var state = try decode(activityJSON)
        state.apply(patch: try decode(#"{"streamingTextAppend":"x"}"#))
        XCTAssertEqual(state.sessionActivity?.count, 3, "a patch without the key keeps the map")

        state.apply(patch: try decode(
            #"{"sessionActivity":{"b":{"status":"waiting_input","generating":false,"phase":"idle","pendingPermission":false,"pendingUserInput":true}}}"#
        ))
        XCTAssertEqual(state.sessionActivity.map { Set($0.keys) }, ["b"], "a chat that left the map is idle")
        XCTAssertEqual(state.activity(for: "b")?.pendingUserInput, true)

        state.apply(patch: try decode(#"{"sessionActivity":null}"#))
        XCTAssertNil(state.sessionActivity)
    }

    func testAMissingOrBlankTitleReadsAsTheOneDefault() {
        let fallback = String(localized: "Untitled chat")
        for title in [nil, "", "   "] {
            XCTAssertEqual(SessionSummary.agentRun(id: "a", title: title).displayTitle, fallback)
        }
        XCTAssertEqual(SessionSummary.agentRun(id: "a", title: "Trip notes").displayTitle, "Trip notes")
        XCTAssertEqual(
            ChatFileRowFacts.originText(.chat(sessionId: "other"), listedFor: "s1") { _ in "" }, fallback,
            "a chat the phone lists without a title wears the same default"
        )
    }

    func testMalformedActivityRowDoesNotDropTheFrame() throws {
        let state = try decode(#"{"sessionId":"a","messages":[],"sessionActivity":{"a":{"phase":7}}}"#)
        XCTAssertEqual(state.sessionId, "a")
        XCTAssertNotNil(state.messages)
        XCTAssertEqual(state.activity(for: "a"), CompanionSessionActivity())
    }

    func testIndicatorRanksAsksAboveTheSpinner() {
        XCTAssertNil(CompanionSessionActivity().indicator)
        XCTAssertEqual(CompanionSessionActivity(status: .running, generating: true).indicator, .running)
        XCTAssertEqual(
            CompanionSessionActivity(status: .waitingPermission, generating: true, pendingPermission: true).indicator, .needsApproval
        )
        XCTAssertEqual(CompanionSessionActivity(status: .waitingInput, generating: true, pendingUserInput: true).indicator, .needsInput)
        XCTAssertEqual(CompanionSessionActivity(status: .failed, phase: "failed", error: "boom").indicator, .failed)
        XCTAssertEqual(
            CompanionSessionActivity(status: .failed, phase: "failed", error: "").indicator, .failed,
            "the runtime keys a failure on the phase, not on a notice"
        )
        XCTAssertEqual(
            CompanionSessionActivity(status: .running, generating: true, phase: "failed", error: "boom").indicator, .running,
            "a resubmitted chat runs before its phase is rewritten"
        )
        XCTAssertNil(CompanionSessionActivity(status: .idle, error: "stale").indicator)
    }

    func testProjectIndicatorPicksTheMostUrgentChat() throws {
        let state = try decode(activityJSON)
        XCTAssertEqual(
            CompanionSessionActivity.indicator(for: ["a", "c"], in: state.sessionActivity), .running
        )
        XCTAssertEqual(
            CompanionSessionActivity.indicator(for: ["a", "b", "c"], in: state.sessionActivity), .needsApproval
        )
        XCTAssertEqual(CompanionSessionActivity.indicator(for: ["c"], in: state.sessionActivity), .failed)
        XCTAssertNil(CompanionSessionActivity.indicator(for: ["zzz"], in: state.sessionActivity))
        XCTAssertNil(CompanionSessionActivity.indicator(for: ["a"], in: nil))
    }

    /// Opening another chat is focus, not a stop: the newly focused chat must
    /// not inherit the stream's running flag, and the chat that lost focus
    /// keeps reading as running from `sessionActivity`.
    func testGeneratingIsPerChatAcrossAFocusChange() throws {
        var state = try decode(activityJSON)
        XCTAssertTrue(state.isGenerating("a"), "focused chat reads the stream")
        XCTAssertTrue(state.isGenerating("b"), "background chat reads its activity row")
        XCTAssertFalse(state.isGenerating("c"))
        XCTAssertFalse(state.isGenerating("new-chat"), "a chat absent from the map is idle")

        // Focus moves to an idle chat while `a` keeps running in the background.
        state = try decode(#"""
        {"sessionId":"d","generating":false,"sessionActivity":{
          "a":{"status":"running","generating":true,"phase":"working","pendingPermission":false,"pendingUserInput":false},
          "d":{"generating":false,"phase":"idle","pendingPermission":false,"pendingUserInput":false}}}
        """#)
        XCTAssertFalse(state.isGenerating("d"))
        XCTAssertTrue(state.isGenerating("a"))
    }
}
