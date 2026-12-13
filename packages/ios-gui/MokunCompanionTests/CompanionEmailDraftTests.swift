import XCTest
@testable import MokunCompanion
import MokunGUIKit

/// `draft_email` rows (`presentation.emailDraft`, runtime
/// `agent/presentation/email-draft.ts`) and the `updateEmailDraft` reply.
final class CompanionEmailDraftTests: XCTestCase {
    private func decode(_ json: String) throws -> ChatMessage {
        try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }

    private func row(_ id: String, role: String, draft: Bool = false) -> ChatMessage {
        var message = ChatMessage(id: id, role: role, text: id, reasoning: nil, createdAt: nil, order: nil)
        if draft {
            message.presentation = try? JSONDecoder().decode(MessagePresentation.self, from: Data(#"""
            {"kind":"tool","phase":"completed","title":"Drafted an email","summary":"","icon":"document",
             "emailDraft":{"to":[],"cc":[],"bcc":[],"subject":"S","body":"B","mailtoUrl":"mailto:"}}
            """#.utf8))
        }
        return message
    }

    func testToolRowWithEmailDraftDecodesAndIsDrawnDecidedByTheStructuredField() throws {
        let message = try decode(#"""
        {"id":"m3","role":"tool","text":"{\"success\":true}","createdAt":1,"order":3,
         "toolName":"anything","toolCallId":"c1",
         "presentation":{"kind":"tool","phase":"completed","title":"Drafted an email","summary":"","icon":"document",
           "emailDraft":{"to":["legal@example.com"],"cc":[],"bcc":["boss@example.com"],
             "subject":"Capacity estimate","body":"Hello team,\n\nplease review.",
             "mailtoUrl":"mailto:legal@example.com?bcc=boss@example.com","editedAt":1760000000000}}}
        """#)
        let draft = try XCTUnwrap(message.emailDraft)
        XCTAssertEqual(draft.to, ["legal@example.com"])
        XCTAssertEqual(draft.bcc, ["boss@example.com"])
        XCTAssertEqual(draft.body, "Hello team,\n\nplease review.")
        XCTAssertEqual(draft.editedAt, 1_760_000_000_000)
        XCTAssertTrue(message.isTranscriptRow)
    }

    func testOtherToolRowsStayOffThePhoneTranscript() throws {
        let tool = try decode(#"""
        {"id":"m4","role":"tool","text":"ok","toolName":"draft_email",
         "presentation":{"kind":"tool","phase":"completed","title":"Read","summary":"","icon":"read"}}
        """#)
        XCTAssertNil(tool.emailDraft)
        XCTAssertFalse(tool.isTranscriptRow)
    }

    func testCardsMoveToTheEndOfTheirTurn() {
        let rows = [
            row("u1", role: "user"),
            row("card1", role: "tool", draft: true),
            row("a1", role: "assistant"),
            row("u2", role: "user"),
            row("a2", role: "assistant"),
            row("card2", role: "tool", draft: true)
        ]
        XCTAssertEqual(
            EmailDraftPlacement.placed(rows).map(\.id),
            ["u1", "a1", "card1", "u2", "a2", "card2"]
        )
    }

    func testLiveTurnKeepsItsCardAfterTheRowsSoFar() {
        let rows = [row("u1", role: "user"), row("card1", role: "tool", draft: true)]
        XCTAssertEqual(EmailDraftPlacement.placed(rows).map(\.id), ["u1", "card1"])
    }

    func testSaveReplyCarriesTheRuntimeMailtoUrlOrItsRefusal() throws {
        let ok = try JSONDecoder().decode(
            CompanionAPI.EmailDraftReply.self,
            from: Data(#"{"result":{"success":true,"mailtoUrl":"mailto:a@example.com?subject=Hi"}}"#.utf8))
        XCTAssertEqual(
            CompanionAPI.EmailDraftReply.saveResult(of: ok),
            EmailDraftSaveResult(success: true, mailtoUrl: "mailto:a@example.com?subject=Hi"))

        let refused = try JSONDecoder().decode(
            CompanionAPI.EmailDraftReply.self,
            from: Data(#"{"result":{"success":false,"reason":"no such email draft"}}"#.utf8))
        XCTAssertEqual(CompanionAPI.EmailDraftReply.saveResult(of: refused).reason, "no such email draft")

        let thrown = try JSONDecoder().decode(
            CompanionAPI.EmailDraftReply.self, from: Data(#"{"result":{"success":false,"error":"boom"}}"#.utf8))
        XCTAssertEqual(CompanionAPI.EmailDraftReply.saveResult(of: thrown).reason, "boom")

        let silent = CompanionAPI.EmailDraftReply.saveResult(of: nil)
        XCTAssertFalse(silent.success)
        XCTAssertNotNil(silent.reason)
    }
}
