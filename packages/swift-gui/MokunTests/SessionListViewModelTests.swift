import XCTest
@testable import Mokun

@MainActor
final class SessionListViewModelTests: XCTestCase {
    func testCancelPendingWorkAbortsDebouncedLoad() async {
        let viewModel = SessionListViewModel()
        viewModel.isLoading = true
        viewModel.scheduleLoadSessions(apiService: .shared, force: true)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(220))
        // Without a connected runtime the load would fail and clear isLoading.
        // Cancellation must leave the pre-cancel flag alone (flight never ran).
        XCTAssertTrue(viewModel.isLoading)
        XCTAssertNil(viewModel.loadError)
    }

    func testProvisionalSessionAppearsAfterPinnedRows() {
        let viewModel = SessionListViewModel()
        viewModel.sessions = [
            SessionSummary(
                id: "pinned",
                title: "Pinned",
                updatedAt: 1,
                messageCount: 1,
                projectName: nil,
                workspaceRoot: "/projects/alpha",
                pinnedAt: 2
            ),
            SessionSummary(
                id: "existing",
                title: "Existing",
                updatedAt: 1,
                messageCount: 1,
                projectName: nil,
                workspaceRoot: "/projects/alpha"
            )
        ]

        viewModel.insertProvisionalSession(id: "fresh", workspaceRoot: "/projects/alpha")

        XCTAssertEqual(viewModel.sessions.map(\.id), ["pinned", "fresh", "existing"])
        XCTAssertEqual(viewModel.sessions[1].workspaceRoot, "/projects/alpha")
    }

    func testDisconnectKeepsTheSidebarList() {
        let viewModel = SessionListViewModel()
        viewModel.sessions = [
            SessionSummary(id: "a", title: "Alpha", updatedAt: 1, messageCount: 1, projectName: nil, workspaceRoot: "/projects/alpha")
        ]
        viewModel.handleConnectionChange(apiService: .shared, connected: false)
        XCTAssertEqual(viewModel.sessions.map(\.id), ["a"])
    }

    func testAFirstMessageComesBackMarkedOnlyWhenItGotNoAnswer() {
        let appState = MokunAppState()
        let inbox = ComposerUnsentInbox()
        let file = StoreAttachment(id: "att-1", label: "notes.pdf", originalPath: nil, kind: "document")
        SessionListViewModel.settleFirstSend(
            .failure(URLError(.timedOut)), chat: "new", text: "summarise this", uploaded: [file],
            appState: appState, inbox: inbox
        )
        XCTAssertEqual(inbox.take(for: "new")?.mayHaveArrived, true)
        SessionListViewModel.settleFirstSend(
            .success(.init(success: true, queued: false)), chat: "new", text: "summarise this", uploaded: [file],
            appState: appState, inbox: inbox
        )
        XCTAssertNil(inbox.take(for: "new"), "a delivered message stays gone")
        SessionListViewModel.settleFirstSend(
            .success(.init(success: false, queued: false, missing: ["att-1"])), chat: "new", text: "summarise this",
            uploaded: [file], appState: appState, inbox: inbox
        )
        let back = inbox.take(for: "new")
        XCTAssertEqual(back?.text, "summarise this")
        XCTAssertEqual(back?.attachments.count, 0)
        XCTAssertEqual(back?.mayHaveArrived, false)
    }
}
