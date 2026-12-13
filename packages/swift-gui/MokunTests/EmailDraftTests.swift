import MokunGUIKit
import XCTest
@testable import Mokun

/// Mac wire decoding and outline placement of the e-mail draft card
/// (`presentation.emailDraft`); splitting and the edit/save rules are tested in MokunGUIKit.
final class EmailDraftTests: XCTestCase {

    func testPresentationDecodesFromWireJsonWithOptionalEditedAt() throws {
        let json = #"""
        {"kind":"tool","phase":"completed","title":"Drafted an email","summary":"","icon":"document",
         "emailDraft":{"to":["legal@example.com"],"cc":[],"bcc":["boss@example.com"],
         "subject":"Einschätzung","body":"Hallo\n\nDanke","mailtoUrl":"mailto:legal@example.com?bcc=boss@example.com","editedAt":1760000000000}}
        """#
        let decoded = try JSONDecoder().decode(MessagePresentation.self, from: Data(json.utf8))
        let draft = try XCTUnwrap(decoded.emailDraft)
        XCTAssertEqual(draft.to, ["legal@example.com"])
        XCTAssertEqual(draft.bcc, ["boss@example.com"])
        XCTAssertEqual(draft.body, "Hallo\n\nDanke")
        XCTAssertEqual(draft.editedAt, 1_760_000_000_000)

        let bare = json.replacingOccurrences(of: #","editedAt":1760000000000"#, with: "")
        let withoutEdit = try JSONDecoder().decode(MessagePresentation.self, from: Data(bare.utf8))
        XCTAssertNil(withoutEdit.emailDraft?.editedAt)
        XCTAssertNil(withoutEdit.sideTask)
    }

    func testRowWithEmailDraftIsOutlineMaterialDecidedByTheStructuredField() throws {
        let json = #"""
        {"id":"m1","role":"tool","text":"t","createdAt":1,"order":1,"toolName":"anything","toolCallId":"c1",
         "presentation":{"kind":"tool","phase":"completed","title":"x","summary":"","icon":"tool",
         "emailDraft":{"to":[],"cc":[],"bcc":[],"subject":"S","body":"B","mailtoUrl":"mailto:"}}}
        """#
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertTrue(message.isOutlineRow)
        guard case .emailDraft(let draft)? = OutlineRowPresentation(message: message)?.kind else {
            return XCTFail("expected an e-mail draft outline row")
        }
        XCTAssertEqual(draft.subject, "S")
    }
}
