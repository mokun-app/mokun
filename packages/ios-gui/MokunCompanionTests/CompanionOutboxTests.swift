import XCTest
@testable import MokunCompanion

/// Messages typed offline: order, cancel, edit, the per-chat cap, and the flush rules.
@MainActor
final class CompanionOutboxTests: XCTestCase {
    private func item(_ id: String, _ text: String, session: String = "s1", surface: String = "chat") -> OutboxItem {
        OutboxItem(id: id, sessionId: session, surface: surface, text: text, createdAt: Date(timeIntervalSince1970: 1))
    }

    func testItemsGoOutOldestFirstPerSurface() {
        var queue = OutboxQueue()
        queue.enqueue(item("1", "first"))
        queue.enqueue(item("2", "in the repo", surface: "repo-a"))
        queue.enqueue(item("3", "second"))
        XCTAssertEqual(queue.pending(surface: "chat").map(\.id), ["1", "3"])
        XCTAssertEqual(queue.pending(surface: "repo-a").map(\.id), ["2"])
    }

    func testCancelAndEditChangeOnlyThatItem() {
        var queue = OutboxQueue()
        queue.enqueue(item("1", "a"))
        queue.enqueue(item("2", "b"))
        queue.edit(id: "2", text: "b2")
        queue.cancel(id: "1")
        XCTAssertEqual(queue.items.map(\.text), ["b2"])
    }

    func testBlankTextDuplicatesAndAnOverfullChatAreRefused() {
        var queue = OutboxQueue()
        XCTAssertFalse(queue.enqueue(item("1", "   ")))
        XCTAssertTrue(queue.enqueue(item("2", "x")))
        XCTAssertFalse(queue.enqueue(item("2", "x again")))
        for index in 0..<OutboxQueue.maxPerChat { queue.enqueue(item("n\(index)", "m")) }
        XCTAssertEqual(queue.items(inSession: "s1").count, OutboxQueue.maxPerChat)
        XCTAssertTrue(queue.enqueue(item("other", "m", session: "s2")))
    }

    func testTheQueueSurvivesARelaunch() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "later", sessionId: "s1", surface: .chat, id: "c1")
        let relaunched = Outbox()
        relaunched.activate(host: scope.host)
        XCTAssertEqual(relaunched.items(inSession: "s1").map(\.text), ["later"])
        XCTAssertEqual(relaunched.items(inSession: "s1").map(\.id), ["c1"], "the client message id is kept for idempotence")
    }

    func testFlushSendsInOrderAndStopsWhenTheMacIsGoneAgain() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        for (id, text) in [("1", "one"), ("2", "two"), ("3", "three")] {
            outbox.enqueue(text: text, sessionId: "s1", surface: .chat, id: id)
        }
        var sent: [String] = []
        await outbox.flush(surface: .chat) { item in
            if item.id == "3" { return .rejected(code: SendResult.unreachableCode, reason: "", missing: []) }
            sent.append(item.id)
            return .sent
        }
        XCTAssertEqual(sent, ["1", "2"])
        XCTAssertEqual(outbox.items(inSession: "s1").map(\.id), ["3"], "the unsent one waits")
    }

    func testARefusedMessageStaysWithItsReasonAndBlocksTheOnesBehindIt() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "one", sessionId: "s1", surface: .chat, id: "1")
        outbox.enqueue(text: "two", sessionId: "s1", surface: .chat, id: "2")
        var attempts = 0
        await outbox.flush(surface: .chat) { _ in
            attempts += 1
            return .rejected(code: nil, reason: "Chat is busy", missing: [])
        }
        XCTAssertEqual(attempts, 1)
        XCTAssertEqual(outbox.refusals["1"], "Chat is busy")
        outbox.cancel(id: "1")
        XCTAssertNil(outbox.refusals["1"])
        XCTAssertEqual(outbox.items(inSession: "s1").map(\.id), ["2"])
    }

    func testARefusedMessageHoldsOnlyItsOwnChat() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "to a chat that is gone", sessionId: "gone", surface: .chat, id: "1")
        outbox.enqueue(text: "behind it", sessionId: "gone", surface: .chat, id: "2")
        outbox.enqueue(text: "another chat", sessionId: "s2", surface: .chat, id: "3")
        var tried: [String] = []
        await outbox.flush(surface: .chat) { item in
            tried.append(item.id)
            return item.sessionId == "gone" ? .rejected(code: nil, reason: "not open", missing: []) : .sent
        }
        XCTAssertEqual(tried, ["1", "3"])
        XCTAssertEqual(outbox.queue.items.map(\.id), ["1", "2"])
        XCTAssertFalse(outbox.hasSendable(surface: .chat), "nothing to retry until the refused one is removed")
        outbox.cancel(id: "1")
        XCTAssertTrue(outbox.hasSendable(surface: .chat))
    }

    func testSendableSkipsARefusedMessageAndWhatWaitsBehindIt() {
        let pending = [item("1", "a"), item("2", "b", session: "s2"), item("3", "c"), item("4", "d", session: "s2")]
        XCTAssertEqual(OutboxQueue.sendable(pending, refused: ["1"]).map(\.id), ["2", "4"])
        XCTAssertEqual(OutboxQueue.sendable(pending, refused: ["3"]).map(\.id), ["1", "2", "4"])
    }

    func testUnreachableIsTheOnlyResultThatMayWait() {
        XCTAssertTrue(SendResult.decode(from: nil).isUnreachable)
        XCTAssertFalse(SendResult.sent.isUnreachable)
        XCTAssertFalse(SendResult.rejected(code: "busy", reason: "x", missing: []).isUnreachable)
    }
}
