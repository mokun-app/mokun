import XCTest
@testable import MokunCompanion

/// Offline transcript cache: the debounce keeps the snapshot of the chat it
/// was taken from, and writes land in request order.
final class CompanionChatCacheTests: XCTestCase {
    private func message(_ id: String, _ text: String) throws -> ChatMessage {
        try JSONDecoder().decode(
            ChatMessage.self, from: Data(#"{"id":"\#(id)","role":"user","text":"\#(text)"}"#.utf8))
    }

    private func snapshot(_ sessionId: String, _ text: String) throws -> ChatCacheSnapshot {
        ChatCacheSnapshot(messages: [try message("m1", text)], sessionId: sessionId)
    }

    func testSwitchingChatsHandsBackTheOldChatsSnapshot() throws {
        var pending = ChatCachePending()
        pending.stage(try snapshot("chat-a", "draft for a"))

        XCTAssertNil(pending.take(unlessFor: "chat-a"), "same chat keeps debouncing")
        let displaced = pending.take(unlessFor: "chat-b")
        XCTAssertEqual(displaced?.sessionId, "chat-a")
        XCTAssertEqual(displaced?.messages.first?.text, "draft for a")
        XCTAssertNil(pending.take(), "handed back once, then empty")
    }

    func testClosedChatIsAlsoDisplaced() throws {
        var pending = ChatCachePending()
        pending.stage(try snapshot("chat-a", "hello"))
        XCTAssertEqual(pending.take(unlessFor: nil)?.sessionId, "chat-a")
    }

    func testStagingKeepsOnlyTheNewestSnapshot() throws {
        var pending = ChatCachePending()
        pending.stage(try snapshot("chat-a", "first"))
        pending.stage(try snapshot("chat-a", "second"))
        XCTAssertEqual(pending.take()?.messages.first?.text, "second")
    }

    func testBlockingWriteLandsAfterEarlierBackgroundWrites() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let sessionId = "test-\(UUID().uuidString)"
        ChatCache.saveInBackground(try snapshot(sessionId, "older"))
        ChatCache.saveAndWait(try snapshot(sessionId, "newer"))
        XCTAssertEqual(ChatCache.loadMessages(for: sessionId).first?.text, "newer")
    }
}
