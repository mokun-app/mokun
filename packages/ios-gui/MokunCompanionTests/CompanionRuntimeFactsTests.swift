import XCTest
@testable import MokunCompanion

/// Facts the Mac sends so the phone does not derive them, and what an older Mac without them still gets.
@MainActor
final class CompanionRuntimeFactsTests: XCTestCase {
    // MARK: - Permission flags

    private func choices(flags: String, raw: String = "") throws -> ApprovalChoices {
        let json = """
        {"toolCallId":"t","toolName":"shell_exec","reason":"r"\(raw),
         "presentation":{"title":"Run","subtitle":"shell","alwaysLabel":"Always","alwaysOptions":[]\(flags)}}
        """
        return ApprovalChoices.make(for: try JSONDecoder().decode(PendingPermission.self, from: Data(json.utf8)))
    }

    func testTheRuntimesFlagsDecideTheCard() throws {
        let refused = try choices(flags: #","canAllow":false,"refused":true,"flagged":true"#)
        XCTAssertEqual(refused.kind, .refused)
        XCTAssertFalse(refused.canAllow)
        XCTAssertTrue(refused.denyIsDefault)

        let plain = try choices(
            flags: #","canAllow":true,"refused":false,"flagged":false"#,
            raw: #","safetyLevel":"secret_write","safetyWarning":"Writes a secret""#)
        XCTAssertEqual(plain.kind, .command)
        XCTAssertTrue(plain.canAllow)
        XCTAssertFalse(plain.denyIsDefault)
    }

    func testAnOlderMacsRawFieldsStillDecide() throws {
        let refused = try choices(flags: "", raw: #","safetyLevel":"secret_write","safetyWarning":"Writes a secret""#)
        XCTAssertEqual(refused.kind, .refused)
        XCTAssertFalse(refused.canAllow)
        XCTAssertTrue(refused.denyIsDefault)
        let plain = try choices(flags: "")
        XCTAssertTrue(plain.canAllow)
        XCTAssertFalse(plain.denyIsDefault)
    }

    // MARK: - Session not open

    private func notOpen(_ error: String) -> Bool {
        CompanionAPI.isSessionNotOpenReply(Data(#"{"id":"r","error":\#(error)}"#.utf8), status: 404)
    }

    func testTheReasonNamesAChatThatIsNotOpen() {
        XCTAssertTrue(notOpen(#"{"code":404,"message":"reworded","reason":"session_not_open"}"#))
        XCTAssertFalse(notOpen(
            #"{"code":404,"message":"Session s1 is not open in this runtime","reason":"unknown_action"}"#))
    }

    func testWithoutAReasonTheTextDecides() {
        XCTAssertTrue(notOpen(#"{"code":404,"message":"Session s1 is not open in this runtime"}"#))
        XCTAssertFalse(notOpen(#"{"code":404,"message":"No such page"}"#))
    }

    // MARK: - Unlisted chats

    private func row(_ id: String, messages: Int) -> SessionSummary {
        SessionSummary(
            id: id, title: "Planting notes", projectName: nil, messageCount: messages, updatedAt: 1,
            projectId: nil, workspaceRoot: nil, kind: "chat",
            projectIcon: nil, projectColor: nil, projectPinned: nil)
    }

    func testAnUnlistedChatIsKeptAndOneInNeitherListIsDropped() throws {
        let reply = Data(#"{"result":{"sessions":[{"id":"a"}],"unlisted":["b"]}}"#.utf8)
        let list = try XCTUnwrap(CompanionAPI.listReply(fromReply: reply, status: 200))
        XCTAssertEqual(list.unlisted, ["b"])
        let before = [row("a", messages: 2), row("b", messages: 2), row("empty", messages: 0)]
        XCTAssertEqual(
            CompanionAPI.droppedChats(before, listed: ["a"], unlisted: list.unlisted), ["empty"])
    }

    func testWithoutUnlistedTheRowDecides() throws {
        let reply = Data(#"{"result":{"sessions":[{"id":"a"}]}}"#.utf8)
        XCTAssertNil(try XCTUnwrap(CompanionAPI.listReply(fromReply: reply, status: 200)).unlisted)
        let before = [row("a", messages: 2), row("b", messages: 2), row("empty", messages: 0)]
        XCTAssertEqual(CompanionAPI.droppedChats(before, listed: ["a"], unlisted: nil), ["b"])
    }

    // MARK: - Automations

    private func failure(_ json: String) throws -> String {
        CompanionAPI.failureMessage(
            try JSONDecoder().decode(CompanionAPI.SuccessResult.self, from: Data(json.utf8)))
    }

    func testARefusedStartShowsTheRuntimesSentence() throws {
        XCTAssertEqual(
            try failure(#"{"success":false,"error":"Automations are switched off.","errorCode":"ai_off"}"#),
            "Automations are switched off.")
        XCTAssertEqual(
            try failure(#"{"success":false,"error":"ai_off","errorCode":"ai_off"}"#),
            CompanionAgentProblemText.unknown)
    }

    func testARedactedTriggerRowDoesNotCostTheStatus() throws {
        let frame = Data(#"""
        {"agentsStatus":{"unreadCount":1,"agents":[],
         "triggerDiagnostics":[{"agent":"filer","title":"Filer","projectId":"p1","code":"folder_missing","message":""}]}}
        """#.utf8)
        let state = try JSONDecoder().decode(CompanionState.self, from: frame)
        XCTAssertEqual(state.agentsStatus?.unreadCount, 1)
    }
}
