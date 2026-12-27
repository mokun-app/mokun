import MokunGUIKit
import XCTest
@testable import Mokun

/// Wire decoding of `presentation.followUps` and the "newest turn only" rule of the chips.
final class FollowUpChipsTests: XCTestCase {

    private func message(_ id: String, role: String, order: Int, presentationFields: String = "") throws -> StoreMessage {
        let presentation = presentationFields.isEmpty ? "" : #","presentation":{"kind":"tool","phase":"completed","title":"x","summary":"","icon":"tool",\#(presentationFields)}"#
        let json = #"{"id":"\#(id)","role":"\#(role)","text":"t","createdAt":1,"order":\#(order)\#(presentation)}"#
        return try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    func testPresentationDecodesSuggestions() throws {
        let json = #"""
        {"kind":"tool","phase":"completed","title":"Suggested follow-ups","summary":"","icon":"tool",
         "followUps":{"suggestions":["Erkläre das genauer","Zeig mir ein Beispiel"]}}
        """#
        let decoded = try JSONDecoder().decode(MessagePresentation.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.followUps?.suggestions, ["Erkläre das genauer", "Zeig mir ein Beispiel"])
        XCTAssertNil(decoded.places)
    }

    func testRowWithFollowUpsIsOutlineMaterialDecidedByTheStructuredField() throws {
        let row = try message("f1", role: "tool", order: 3, presentationFields: #""followUps":{"suggestions":["Weiter"]}"#)
        XCTAssertTrue(row.isOutlineRow)
        guard case .followUps(let followUps)? = OutlineRowPresentation(message: row)?.kind else {
            return XCTFail("expected a follow-ups outline row")
        }
        XCTAssertEqual(followUps.suggestions, ["Weiter"])
    }

    func testChipsBelongToTheNewestTurnOnly() throws {
        let user1 = try message("u1", role: "user", order: 1)
        let oldRow = try message("f1", role: "tool", order: 2, presentationFields: #""followUps":{"suggestions":["a"]}"#)
        let user2 = try message("u2", role: "user", order: 3)
        let newRow = try message("f2", role: "tool", order: 4, presentationFields: #""followUps":{"suggestions":["b"]}"#)
        let transcript = [user1, oldRow, user2, newRow]

        XCTAssertFalse(FollowUpChipsPolicy.isVisible(row: oldRow, in: transcript, isGenerating: false))
        XCTAssertTrue(FollowUpChipsPolicy.isVisible(row: newRow, in: transcript, isGenerating: false))
    }

    func testChipsDisappearWhenTheUserSendsOrARunStarts() throws {
        let user = try message("u1", role: "user", order: 1)
        let row = try message("f1", role: "tool", order: 2, presentationFields: #""followUps":{"suggestions":["a"]}"#)

        XCTAssertTrue(FollowUpChipsPolicy.isVisible(row: row, in: [user, row], isGenerating: false))
        XCTAssertFalse(FollowUpChipsPolicy.isVisible(row: row, in: [user, row], isGenerating: true))
        let next = try message("u2", role: "user", order: 3)
        XCTAssertFalse(FollowUpChipsPolicy.isVisible(row: row, in: [user, row, next], isGenerating: false))
    }

    func testTranscriptWithoutAUserMessageStillOffersTheChips() {
        XCTAssertTrue(FollowUpChipsPolicy.isVisible(rowOrder: 2, lastUserOrder: nil, isGenerating: false))
    }
}
