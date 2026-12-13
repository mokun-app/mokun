import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// A tap's answer says whether the page's focus now takes typed text; the store turns it into the focus
/// the pane view raises or drops the keyboard for.
@MainActor
final class CompanionBrowserPaneFocusTests: XCTestCase {
    private final class Transport: BrowserPaneTransport {
        var answers: [BrowserPaneActionResult] = []
        private(set) var sent: [String] = []

        func browserPaneAction(_ method: String, params: [String: Any], sessionId: String) async -> BrowserPaneActionResult {
            sent.append(method)
            return answers.isEmpty ? BrowserPaneActionResult(success: true, reason: nil) : answers.removeFirst()
        }

        func readBrowserFrame(sessionId: String, afterSeq: Int?, waitMs: Int) async -> BrowserPaneFrameRead? { nil }
    }

    func testTheInputAnswerCarriesWhetherTheFocusTakesText() {
        let typed = BrowserPaneActionResult.parse(Data(#"{"result":{"success":true,"editable":true}}"#.utf8))
        XCTAssertEqual(typed, BrowserPaneActionResult(success: true, reason: nil, editable: true))
        let plain = BrowserPaneActionResult.parse(Data(#"{"result":{"success":true}}"#.utf8))
        XCTAssertNil(plain.editable)
    }

    func testEachTapReportsWhereTheFocusLanded() async {
        let transport = Transport()
        transport.answers = [
            BrowserPaneActionResult(success: true, reason: nil, editable: true),
            BrowserPaneActionResult(success: true, reason: nil, editable: true),
            BrowserPaneActionResult(success: true, reason: nil, editable: false),
        ]
        let store = BrowserPaneStore(transport: transport)
        store.start(sessionId: "chat-1")
        defer { store.stop() }

        store.send(.click(x: 10, y: 10, button: "left"))
        await waitFor { store.pageFocus?.seq == 1 }
        XCTAssertEqual(store.pageFocus, BrowserPageFocus(seq: 1, takesText: true))

        // A second field is a new focus even though it takes text too: the typing field starts over.
        store.send(.click(x: 10, y: 60, button: "left"))
        await waitFor { store.pageFocus?.seq == 2 }
        XCTAssertEqual(store.pageFocus, BrowserPageFocus(seq: 2, takesText: true))

        store.send(.click(x: 10, y: 300, button: "left"))
        await waitFor { store.pageFocus?.seq == 3 }
        XCTAssertEqual(store.pageFocus, BrowserPageFocus(seq: 3, takesText: false))
    }

    func testTypingLeavesTheFocusAlone() async {
        let transport = Transport()
        transport.answers = [BrowserPaneActionResult(success: true, reason: nil, editable: false)]
        let store = BrowserPaneStore(transport: transport)
        store.start(sessionId: "chat-1")
        defer { store.stop() }
        store.send(.text("hello"))
        await waitFor { transport.sent.contains("browserPaneInput") }
        await Task.yield()
        XCTAssertNil(store.pageFocus)
    }

    private func waitFor(_ condition: @MainActor () -> Bool) async {
        for _ in 0..<200 where !condition() { try? await Task.sleep(for: .milliseconds(5)) }
    }
}
