import XCTest
@testable import Mokun

@MainActor
final class TerminalSelectionTests: XCTestCase {
    func testTheButtonStandsBelowTheSelectionAndMovesWithIt() {
        let selection = TerminalSelection()
        selection.end = CGPoint(x: 80, y: 45)
        selection.show("FAIL one\n", rowHeight: 20, topRow: 100)
        XCTAssertEqual(selection.text, "FAIL one")
        XCTAssertEqual(selection.place, CGPoint(x: 80, y: 60))
        selection.topRow = 101
        XCTAssertEqual(selection.place, CGPoint(x: 80, y: 40))
    }

    func testOnlyBlanksOfferNothing() {
        let selection = TerminalSelection()
        selection.show(" \n  ", rowHeight: 20, topRow: 0)
        XCTAssertNil(selection.text)
    }

    func testTheTextGoesToTheChatAsAFileNamedAfterItsLines() throws {
        let selection = TerminalSelection()
        var added = 0
        selection.onAdded = { added += 1 }
        selection.show("$ npm test\n\n1 failed", rowHeight: 20, topRow: 0)
        let composer = Composer()
        NotificationCenter.default.addObserver(composer, selector: #selector(Composer.take), name: .mokunAttachDroppedContent, object: nil)

        selection.addToChat()

        guard case .file(let url, let label, let owned)? = composer.received?.candidates.first else { return XCTFail("no file") }
        defer { try? FileManager.default.removeItem(at: url) }
        XCTAssertEqual(label, String(localized: "Terminal, \(3) lines"))
        XCTAssertEqual(owned, url)
        XCTAssertEqual(try String(contentsOf: url, encoding: .utf8), "$ npm test\n\n1 failed")
        XCTAssertNil(selection.text)
        XCTAssertEqual(added, 1)
    }

    private final class Composer: NSObject {
        var received: AttachmentImport?
        @objc func take(_ note: Notification) { received = note.object as? AttachmentImport }
    }
}
