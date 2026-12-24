import UIKit
import XCTest
@testable import MokunCompanion

/// A chat the computer no longer lists: its stored files go, a waiting message of it stays.
@MainActor
final class CompanionUnlistedChatTests: XCTestCase {
    private func row(_ id: String) -> SessionSummary { .agentRun(id: id, title: "Planting notes") }

    private func storeEverything(of sessionId: String) throws {
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [try offlineMessage("m1", "hello")], sessionId: sessionId))
        ChatCache.saveFullText("long text", sessionId: sessionId, messageId: "m1")
        ChatCache.saveStepBodies(.init(output: "done", failure: nil), sessionId: sessionId, messageId: "m1")
        ChatCache.saveTurn([], sessionId: sessionId, turnId: "t1")
        ChatCache.saveImage(Data([1]), key: "ws|\(sessionId)|bed.png")
        ChatCache.saveImage(Data([2]), key: "art|\(sessionId)|plan.png")
        ChatCache.drain()
    }

    private func assertStored(_ sessionId: String, _ expected: Bool, line: UInt = #line) {
        ChatCache.drain()
        XCTAssertEqual(ChatCache.hasTranscript(for: sessionId), expected, line: line)
        XCTAssertEqual(ChatCache.loadFullText(sessionId: sessionId, messageId: "m1") != nil, expected, line: line)
        XCTAssertEqual(ChatCache.loadStepBodies(sessionId: sessionId, messageId: "m1") != nil, expected, line: line)
        XCTAssertEqual(ChatCache.loadTurn(sessionId: sessionId, turnId: "t1") != nil, expected, line: line)
        XCTAssertEqual(ChatCache.loadImage(key: "ws|\(sessionId)|bed.png") != nil, expected, line: line)
        XCTAssertEqual(ChatCache.loadImage(key: "art|\(sessionId)|plan.png") != nil, expected, line: line)
    }

    /// The shared outbox, pointed at the scope's Mac.
    private func outbox(_ scope: OfflineTestScope) -> Outbox {
        let outbox = Outbox.shared
        outbox.activate(host: scope.host)
        return outbox
    }

    func testAListWithoutAChatRemovesItsFilesAndStrandsItsMessage() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = outbox(scope)
        defer { outbox.forget(host: scope.host) }
        try storeEverything(of: "kept")
        try storeEverything(of: "dropped")
        outbox.enqueue(text: "water on Friday", sessionId: "dropped", surface: .chat, id: "c1")
        let api = CompanionAPI()
        api.sessions = [row("kept"), row("dropped")]

        api.applyListing([row("kept")], catalog: nil)

        assertStored("kept", true)
        assertStored("dropped", false)
        XCTAssertEqual(outbox.stranded.map(\.text), ["water on Friday"])
        XCTAssertTrue(outbox.items(inSession: "dropped").isEmpty)
        XCTAssertFalse(outbox.hasSendable(surface: .chat))
        XCTAssertEqual(ChatCache.loadOutbox().stranded.map(\.id), ["c1"], "the message outlives the chat's files")
    }

    func testAChatTheStoredListStillNamesLosesItsFilesAfterARelaunch() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        try storeEverything(of: "left-while-closed")
        ChatCache.saveSessions([row("kept"), row("left-while-closed")])
        ChatCache.drain()

        CompanionAPI().applyListing([row("kept")], catalog: nil)

        assertStored("left-while-closed", false)
    }

    func testAChatNoListEverNamedKeepsItsFiles() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        try storeEverything(of: "inbox-run")
        let api = CompanionAPI()
        api.sessions = [row("kept")]

        api.applyListing([row("kept")], catalog: nil)

        assertStored("inbox-run", true)
    }

    func testARunChatThatLeavesTheListKeepsItsFilesAndItsMessage() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = outbox(scope)
        defer { outbox.forget(host: scope.host) }
        try storeEverything(of: "run")
        outbox.enqueue(text: "and the roses", sessionId: "run", surface: .chat, id: "c1")
        var run = row("run")
        run.origin = CompanionRunOrigin(agent: "gardener", trigger: "schedule")
        let api = CompanionAPI()
        api.sessions = [run]

        api.applyListing([row("kept")], catalog: nil)

        assertStored("run", true)
        XCTAssertTrue(outbox.stranded.isEmpty)
    }

    func testAnswersThatNameNoListRemoveNothing() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        try storeEverything(of: "kept")
        // Never connected, so the list request gets no answer.
        await CompanionAPI().refreshSessions()
        assertStored("kept", true)
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: Data(#"{"error":"no runtime"}"#.utf8), status: 200))
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: Data(#"{"result":{"sessions":[]}}"#.utf8), status: 503))
        XCTAssertNil(CompanionAPI.listedSessions(fromReply: Data(#"{"result":{"sessions":[{}]}}"#.utf8), status: 200))
    }

    func testAReturningChatsMessageGoesOutOnlyWhenThePersonSendsIt() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = outbox(scope)
        defer { outbox.forget(host: scope.host) }
        outbox.enqueue(text: "later", sessionId: "s1", surface: .chat, id: "c1")
        let api = CompanionAPI()
        api.sessions = [row("s1")]
        api.applyListing([], catalog: nil)
        api.applyListing([row("s1")], catalog: nil)
        XCTAssertTrue(outbox.stranded.isEmpty)
        XCTAssertEqual(outbox.items(inSession: "s1").map(\.isHeld), [true])
        XCTAssertFalse(outbox.hasSendable(surface: .chat))
        XCTAssertEqual(ChatCache.loadOutbox().items.map(\.isHeld), [true], "held over a relaunch")
        let held = try XCTUnwrap(outbox.items(inSession: "s1").first)
        XCTAssertEqual(
            OutboxList.status(of: held, refusal: nil, host: "Mac"),
            String(localized: "Not sent yet. Send it when you are ready."))

        outbox.enqueue(text: "typed since", sessionId: "s1", surface: .chat, id: "c2")
        var sent: [String] = []
        await outbox.flush(surface: .chat) { item in
            sent.append(item.id)
            return .sent
        }
        XCTAssertEqual(sent, ["c2"], "a held message blocks nothing and does not go by itself")

        outbox.release(id: "c1")
        await outbox.flush(surface: .chat) { item in
            sent.append(item.id)
            return .sent
        }
        XCTAssertEqual(sent, ["c2", "c1"])
    }

    func testAChatThatIsDroppedAgainStrandsItsHeldMessage() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "later", sessionId: "s1", surface: .chat, id: "c1")
        outbox.follow(returned: [], dropped: ["s1"])
        outbox.follow(returned: ["s1"], dropped: [])
        outbox.follow(returned: [], dropped: ["s1"])
        XCTAssertEqual(outbox.stranded.map(\.isHeld), [false])
    }

    func testAChatThatWasNeverListedKeepsItsMessageWaiting() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "for a run", sessionId: "run-1", surface: .chat, id: "c1")
        outbox.follow(returned: ["s1"], dropped: [])
        XCTAssertTrue(outbox.stranded.isEmpty)
    }

    func testASendToAChatTheComputerDoesNotHaveStrandsItsMessages() async throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "one", sessionId: "gone", surface: .chat, id: "1")
        outbox.enqueue(text: "two", sessionId: "gone", surface: .chat, id: "2")
        outbox.enqueue(text: "three", sessionId: "s2", surface: .chat, id: "3")
        let notOpen = Data(#"{"error":{"code":404,"message":"Session gone is not open in this runtime"}}"#.utf8)
        var tried: [String] = []
        await outbox.flush(surface: .chat) { item in
            tried.append(item.id)
            return item.sessionId == "gone" ? SendResult.ofSend(data: notOpen, status: 404) : .sent
        }
        XCTAssertEqual(tried, ["1", "3"])
        XCTAssertEqual(outbox.stranded.map(\.id), ["1", "2"])
        XCTAssertTrue(outbox.refusals.isEmpty)
    }

    func testDeleteRemovesAStrandedMessageAndCopyDoesNot() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let outbox = Outbox()
        outbox.activate(host: scope.host)
        outbox.enqueue(text: "keep these words", sessionId: "s1", surface: .chat, id: "c1")
        outbox.follow(returned: [], dropped: ["s1"])
        let pasteboard = UIPasteboard.withUniqueName()
        defer { UIPasteboard.remove(withName: pasteboard.name) }

        OutboxList.copy(try XCTUnwrap(outbox.stranded.first), to: pasteboard)
        XCTAssertEqual(pasteboard.string, "keep these words")
        XCTAssertEqual(outbox.stranded.map(\.id), ["c1"])

        outbox.cancel(id: "c1")
        XCTAssertTrue(outbox.stranded.isEmpty)
        XCTAssertTrue(ChatCache.loadOutbox().items.isEmpty)
    }

    func testAQueueStoredWithoutTheMarkStillReads() throws {
        let stored = Data(#"{"items":[{"id":"c1","sessionId":"s1","surface":"chat","text":"hi","createdAt":1}]}"#.utf8)
        let queue = try JSONDecoder().decode(OutboxQueue.self, from: stored)
        XCTAssertEqual(queue.pending(surface: "chat").map(\.id), ["c1"])
    }
}
