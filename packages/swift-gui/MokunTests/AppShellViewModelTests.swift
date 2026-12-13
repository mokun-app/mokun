import XCTest
@testable import Mokun

@MainActor
final class AppShellViewModelTests: XCTestCase {
    func testCancelPendingWorkAbortsPermissionFlight() async {
        let viewModel = AppShellViewModel()
        let appState = MokunAppState()
        var unresolved = 0
        viewModel.resolvePermission(
            allowed: true,
            toolCallId: "tool-1",
            apiService: .shared,
            appState: appState,
            onUnresolved: { unresolved += 1 }
        )
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(120))
        XCTAssertEqual(unresolved, 0, "a cancelled flight must not report an unresolved approval")
        XCTAssertNil(appState.toast, "a cancelled flight must not toast its failure")
    }

    func testHighlightAimedAtAnotherChatDoesNotSurviveTheNextOpen() {
        let appState = MokunAppState()
        appState.highlightMessage("m1", inSession: "chat-a")
        appState.dropHighlightNotAimed(at: "chat-a")
        XCTAssertEqual(appState.highlightMessageId, "m1", "the chat the hit aims at keeps it")
        appState.dropHighlightNotAimed(at: "chat-b")
        XCTAssertNil(appState.highlightMessageId)
        XCTAssertNil(appState.highlightSessionId)
    }

    func testHighlightRaisedByTheOpenChatEndsWhenAnotherChatOpens() {
        let appState = MokunAppState()
        appState.highlightMessageId = "find-hit"
        appState.dropHighlightNotAimed(at: "chat-b")
        XCTAssertNil(appState.highlightMessageId)
    }

    func testUpdateWindowWidthNeverGoesNegative() {
        let viewModel = AppShellViewModel()
        viewModel.updateWindowWidth(-20)
        XCTAssertEqual(viewModel.lastWindowWidth, 0)
        viewModel.updateWindowWidth(1_470)
        XCTAssertEqual(viewModel.lastWindowWidth, 1_470)
    }
}
