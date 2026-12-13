import XCTest
@testable import MokunCompanion

/// What a project save sends, what the pane's address bar hands the runtime, and which viewport a restart
/// puts back.
@MainActor
final class CompanionPaneAndProjectFixesTests: XCTestCase {
    private final class Recorder: BrowserPaneTransport {
        private(set) var calls: [(method: String, params: [String: Any])] = []
        func browserPaneAction(_ method: String, params: [String: Any], sessionId: String) async -> BrowserPaneActionResult {
            calls.append((method, params))
            return BrowserPaneActionResult(success: true, reason: nil)
        }
        func readBrowserFrame(sessionId: String, afterSeq: Int?, waitMs: Int) async -> BrowserPaneFrameRead? { nil }
    }

    // MARK: - Project save

    func testInstructionsAreSentOnlyWhenTheUserWroteThem() {
        XCTAssertNil(ProjectInstructionsPlan.send(edited: false, text: ""))
        XCTAssertNil(ProjectInstructionsPlan.send(edited: false, text: "loaded text"))
        XCTAssertEqual(ProjectInstructionsPlan.send(edited: true, text: ""), "")
        XCTAssertEqual(ProjectInstructionsPlan.send(edited: true, text: "be brief"), "be brief")
    }

    func testANewProjectNeedsAFollowUpOnlyForNonBlankInstructions() {
        XCTAssertTrue(ProjectInstructionsPlan.needsFollowUp(creating: true, instructions: "be brief"))
        XCTAssertFalse(ProjectInstructionsPlan.needsFollowUp(creating: true, instructions: "  \n"))
        XCTAssertFalse(ProjectInstructionsPlan.needsFollowUp(creating: true, instructions: nil))
        XCTAssertFalse(ProjectInstructionsPlan.needsFollowUp(creating: false, instructions: "be brief"))
    }

    // MARK: - Address

    func testTheAddressGoesToTheRuntimeAsTyped() async {
        let transport = Recorder()
        let store = BrowserPaneStore(transport: transport)
        store.start(sessionId: "chat-1")
        defer { store.stop() }
        for text in ["  weather in berlin ", "localhost:3000", "example.org/a", "https://example.org"] {
            store.navigate(to: text)
        }
        store.navigate(to: "   ")
        for _ in 0..<50 where transport.calls.filter({ $0.method == "browserPaneNavigate" }).count < 4 {
            try? await Task.sleep(for: .milliseconds(20))
        }
        let urls = transport.calls.filter { $0.method == "browserPaneNavigate" }.compactMap { $0.params["url"] as? String }
        XCTAssertEqual(Set(urls), ["weather in berlin", "localhost:3000", "example.org/a", "https://example.org"])
        XCTAssertEqual(urls.count, 4)
    }

    // MARK: - Viewport

    func testAnUnacknowledgedRestoreOfThisChatIsTheOriginal() {
        let mac = BrowserPaneState.Viewport(width: 1280, height: 800)
        let phone = BrowserPaneState.Viewport(width: 390, height: 700)
        XCTAssertEqual(
            BrowserPaneStore.originalViewport(pending: ("chat-1", mac), sessionId: "chat-1", observed: phone), mac)
        XCTAssertEqual(
            BrowserPaneStore.originalViewport(pending: ("chat-2", mac), sessionId: "chat-1", observed: phone), phone)
        XCTAssertEqual(BrowserPaneStore.originalViewport(pending: nil, sessionId: "chat-1", observed: phone), phone)
        XCTAssertNil(BrowserPaneStore.originalViewport(pending: nil, sessionId: "chat-1", observed: nil))
    }
}
