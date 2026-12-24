import XCTest
@testable import MokunCompanion

/// A code chat whose folder the computer cannot reach stays listed: nothing of it is dropped or sent.
@MainActor
final class CompanionUnavailableFolderTests: XCTestCase {
    private func chat(_ id: String, unavailable: Bool = false) -> SessionSummary {
        var row = SessionSummary(
            id: id, title: "Irrigation timer", projectName: "garden", messageCount: 2, updatedAt: 1,
            projectId: "repo-a", workspaceRoot: nil, kind: "code",
            projectIcon: nil, projectColor: nil, projectPinned: nil)
        if unavailable { row.unavailable = true }
        return row
    }

    func testTheMarkIsReadFromTheListAndAbsentMeansAvailable() throws {
        let reply = Data(#"{"result":{"sessions":[{"id":"a","unavailable":true},{"id":"b"}]}}"#.utf8)
        let rows = try XCTUnwrap(CompanionAPI.listedSessions(fromReply: reply, status: 200))
        XCTAssertEqual(rows.map(\.isUnavailable), [true, false])
        let stored = try JSONDecoder().decode([SessionSummary].self, from: JSONEncoder().encode(rows))
        XCTAssertEqual(stored.map(\.isUnavailable), [true, false])
        XCTAssertTrue(rows[0].onRepo(CodeProject(projectId: "repo-a", name: "garden", live: false)).isUnavailable)
    }

    func testTheListRowDecidesOverTheOneTheChatWasOpenedWith() {
        XCTAssertTrue(SessionSummary.isUnavailable(chat("a"), in: [chat("a", unavailable: true)]))
        XCTAssertFalse(SessionSummary.isUnavailable(chat("a", unavailable: true), in: [chat("a")]))
        XCTAssertTrue(SessionSummary.isUnavailable(chat("a", unavailable: true), in: []))
    }

    func testItsFilesStayAndItsMessageWaitsUntilTheFolderIsBack() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox.shared
        outbox.activate(host: scope.host)
        defer { outbox.forget(host: scope.host) }
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [try offlineMessage("m1", "hello")], sessionId: "a"))
        let repo = RuntimeSurface.code(projectId: "repo-a")
        outbox.enqueue(text: "water at six", sessionId: "a", surface: repo, id: "c1")
        let api = CompanionAPI()
        api.sessions = [chat("a")]

        api.applyListing([chat("a", unavailable: true)], catalog: nil)
        ChatCache.drain()

        XCTAssertTrue(ChatCache.hasTranscript(for: "a"))
        XCTAssertTrue(outbox.stranded.isEmpty)
        XCTAssertEqual(outbox.items(inSession: "a").map(\.isHeld), [false])
        XCTAssertFalse(outbox.hasSendable(surface: repo))
        var sent: [String] = []
        await outbox.flush(surface: repo) { item in
            sent.append(item.id)
            return .sent
        }
        XCTAssertTrue(sent.isEmpty)

        api.applyListing([chat("a")], catalog: nil)
        ChatCache.drain()

        XCTAssertTrue(outbox.hasSendable(surface: repo))
        await outbox.flush(surface: repo) { item in
            sent.append(item.id)
            return .sent
        }
        XCTAssertEqual(sent, ["c1"])
    }
}
