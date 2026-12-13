import XCTest
@testable import MokunCompanion

/// The Designs page: what the phone makes of the Mac's project catalog, page listing and comment pins.
final class CompanionDesignsTests: XCTestCase {
    private func data(_ json: String) -> Data { Data(json.utf8) }

    // MARK: Catalog

    func testACatalogRowKeepsItsDesignFolder() throws {
        let reply = data(#"""
        {"result":{"projects":[
          {"id":"d1","name":"Bakery site","design":{"outputType":"website","folderId":"f1"}},
          {"id":"d2","name":"Loose idea","design":{}},
          {"id":"c1","name":"Trip"}],
         "designFolders":[{"id":"f1","name":"Corner Bakery"}]}}
        """#)
        let entries = try XCTUnwrap(ChatProjectEntry.decodeList(reply: reply))
        XCTAssertEqual(entries.map(\.isDesign), [true, true, false])
        XCTAssertEqual(entries.map(\.designFolderId), ["f1", nil, nil])
        XCTAssertEqual(ChatProjectEntry.decodeDesignFolderNames(reply: reply), ["f1": "Corner Bakery"])
    }

    func testAnOlderMacWithoutFoldersHasNoFolderNames() {
        XCTAssertEqual(ChatProjectEntry.decodeDesignFolderNames(reply: data(#"{"result":{"projects":[]}}"#)), [:])
    }

    // MARK: Listing

    func testUnitsDecodeWithTheirPagesAndDeckFlag() throws {
        let reply = data(#"""
        {"result":{"success":true,"units":[
          {"sessionId":"s1","unit":"artifacts/landing","modifiedAt":20,"exports":["pdf","png"],
           "pages":[{"ref":"artifacts/landing/a.html","title":"Landing A","modifiedAt":20},
                    {"ref":"artifacts/landing/b.html","modifiedAt":19}]},
          {"sessionId":"s2","unit":"artifacts/pitch","modifiedAt":30,"exports":["pdf","pptx"],
           "pages":[{"ref":"artifacts/pitch/deck.html","title":"Pitch"}]},
          {"sessionId":"s3","unit":"artifacts/empty","pages":[]},
          {"unit":"artifacts/nameless","pages":[{"ref":"x.html"}]}]}}
        """#)
        let units = try XCTUnwrap(DesignListing.decodeUnits(reply: reply))
        XCTAssertEqual(units.map(\.unit), ["artifacts/landing", "artifacts/pitch"])
        XCTAssertEqual(units.map(\.isDeck), [false, true])
        XCTAssertEqual(units[0].pages.map(\.label), ["Landing A", "b"])
    }

    func testAFailedListingIsNilNotEmpty() {
        XCTAssertNil(DesignListing.decodeUnits(reply: data(#"{"result":{"success":false,"error":"x"}}"#)))
        XCTAssertNil(DesignListing.decodeUnits(reply: data("not json")))
    }

    func testPagesAreListedNewestFolderFirst() throws {
        let reply = data(#"""
        {"result":{"units":[
          {"sessionId":"s1","unit":"artifacts/old","modifiedAt":1,"pages":[{"ref":"artifacts/old/i.html"}]},
          {"sessionId":"s2","unit":"artifacts/new","modifiedAt":9,"exports":["pptx"],"pages":[{"ref":"artifacts/new/i.html"}]}]}}
        """#)
        let pages = DesignListing.pages(of: try XCTUnwrap(DesignListing.decodeUnits(reply: reply)))
        XCTAssertEqual(pages.map(\.id), ["s2/artifacts/new/i.html", "s1/artifacts/old/i.html"])
        XCTAssertEqual(pages.map(\.isDeck), [true, false])
    }

    func testAChangedPageGetsAnotherPictureKey() {
        let before = DesignPageRef(sessionId: "s", page: DesignPage(ref: "a.html", title: nil, modifiedAt: 1), isDeck: false)
        let after = DesignPageRef(sessionId: "s", page: DesignPage(ref: "a.html", title: nil, modifiedAt: 2), isDeck: false)
        XCTAssertNotEqual(before.pictureKey, after.pictureKey)
        XCTAssertEqual(before.id, after.id)
    }

    // MARK: Summaries

    func testDesignsComeFromDesignProjectsThatHaveAChat() throws {
        let catalog = [
            ChatProjectEntry(id: "d1", name: "Bakery site", isDesign: true, designFolderId: "f1"),
            ChatProjectEntry(id: "d2", name: "Loose idea", isDesign: true),
            ChatProjectEntry(id: "d3", name: "No chat yet", isDesign: true),
            ChatProjectEntry(id: "c1", name: "Trip"),
        ]
        let chats = try JSONDecoder().decode([SessionSummary].self, from: data(#"""
        [{"id":"a","projectId":"d1","projectDesign":true,"updatedAt":10},
         {"id":"b","projectId":"d1","projectDesign":true,"updatedAt":30},
         {"id":"c","projectId":"d2","projectDesign":true,"updatedAt":40}]
        """#))
        let designs = DesignListing.summaries(catalog: catalog, folderNames: ["f1": "Corner Bakery"], designChats: chats)
        XCTAssertEqual(designs.map(\.id), ["d2", "d1"])
        XCTAssertEqual(designs.map(\.folderName), [nil, "Corner Bakery"])
        XCTAssertEqual(designs.map(\.readingChatId), ["c", "b"])
    }

    // MARK: Comments

    func testCommentsDecodeAndSeparateOpenFromResolved() throws {
        let reply = data(#"""
        {"result":{"success":true,"revision":4,"comments":[
          {"id":"p1","text":"Make the header calmer","author":"user","resolved":false,"anchor":{"selector":"body"}},
          {"id":"p2","text":"Done","author":"mokun","resolved":true,"sentAt":"2026-01-02T10:00:00Z"},
          {"id":"p3","text":"Sent one","sentAt":"2026-01-02T10:00:00Z"}]}}
        """#)
        let comments = try XCTUnwrap(DesignComments.decode(reply: reply))
        XCTAssertEqual(comments.revision, 4)
        XCTAssertEqual(comments.open.map(\.id), ["p1", "p3"])
        XCTAssertEqual(comments.open.map(\.isSent), [false, true])
        XCTAssertEqual(comments.comments[1].author, "mokun")
    }

    func testAStaleWriteCarriesTheCurrentPins() throws {
        let reply = data(#"{"result":{"success":false,"conflict":true,"revision":7,"comments":[{"id":"p1","text":"x"}]}}"#)
        XCTAssertTrue(DesignComments.isConflict(reply: reply))
        XCTAssertEqual(try XCTUnwrap(DesignComments.decode(reply: reply)).revision, 7)
    }

    func testARefusedWriteIsNotAListing() {
        XCTAssertNil(DesignComments.decode(reply: data(#"{"result":{"success":false,"error":"x"}}"#)))
    }

    func testAPhoneCommentIsAboutTheWholePage() throws {
        let op = try XCTUnwrap(DesignComments.addOp(text: "Warmer colours").first)
        XCTAssertEqual(op["op"] as? String, "add")
        XCTAssertEqual(op["text"] as? String, "Warmer colours")
        let anchor = try XCTUnwrap(op["anchor"] as? [String: Any])
        XCTAssertEqual(anchor["selector"] as? String, "body")
    }

    func testASendAnswerIsSentOrRefusedWithTheMacsReason() {
        let sent = DesignSendReply.decode(reply: data(#"{"result":{"success":true,"revision":5,"comments":[{"id":"p1","text":"x","sentAt":"t"}]}}"#))
        XCTAssertEqual(sent, .sent(DesignComments(revision: 5, comments: [
            DesignComment(id: "p1", text: "x", author: "user", resolved: false, sentAt: "t")])))
        XCTAssertEqual(
            DesignSendReply.decode(reply: data(#"{"result":{"success":false,"error":"Nothing to send."}}"#)),
            .refused("Nothing to send."))
        XCTAssertEqual(DesignSendReply.decode(reply: nil), .refused(nil))
    }
}
