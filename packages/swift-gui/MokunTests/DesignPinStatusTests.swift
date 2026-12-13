import XCTest
@testable import Mokun

/// What the comments sidebar says about a pin: the status chip and the tab a
/// pin sits in, both read from the pin's own fields.
final class DesignPinStatusTests: XCTestCase {
    private let anchor = DesignPinAnchor(
        selector: "main > h1", label: "Heading",
        rect: DesignPreviewRect(x: 0, y: 0, width: 10, height: 10), viewportWidth: 100, viewportHeight: 100
    )

    private func pin(_ id: String, resolved: Bool = false, sentAt: String? = nil, detached: Bool = false) -> DesignPin {
        DesignPin(id: id, anchor: anchor, text: id, author: "user", resolved: resolved, sentAt: sentAt, detached: detached)
    }

    func testAPinNotSentIsANoteASentOneIsSentAndAResolvedOneIsResolved() {
        XCTAssertEqual(DesignPinStatus(pin("a")), .note)
        XCTAssertEqual(DesignPinStatus(pin("b", sentAt: "2026-10-08")), .sent)
        XCTAssertEqual(DesignPinStatus(pin("c", resolved: true)), .resolved)
        XCTAssertEqual(DesignPinStatus(pin("d", resolved: true, sentAt: "2026-10-08")), .resolved, "resolved wins over sent")
        XCTAssertEqual(DesignPinStatus(pin("e", detached: true)), .note, "a gone element does not change the status")
    }

    func testTheTabsSplitPinsByResolvedAndKeepDetachedOnesOpen() {
        let pins = DesignPins(pins: [pin("a"), pin("b", resolved: true), pin("c", detached: true), pin("d", resolved: true)])
        XCTAssertEqual(pins.pins(in: .open).map(\.id), ["a", "c"])
        XCTAssertEqual(pins.pins(in: .done).map(\.id), ["b", "d"])
        XCTAssertEqual(DesignPins.empty.pins(in: .open), [])
    }
}
