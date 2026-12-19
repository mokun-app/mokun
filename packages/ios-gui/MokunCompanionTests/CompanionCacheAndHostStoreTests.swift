import XCTest
@testable import MokunCompanion

/// Bounded transcript cache and the saved-host list's tolerance for one bad entry.
final class CompanionCacheAndHostStoreTests: XCTestCase {
    func testPurgingOneMacLeavesTheOthersAlone() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let message = try JSONDecoder().decode(
            ChatMessage.self, from: Data(#"{"id":"m1","role":"user","text":"hello"}"#.utf8))
        let other = UUID()
        ChatCache.activate(other)
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [message], sessionId: "chat-b"))
        ChatCache.activate(scope.host)
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [message], sessionId: "chat-a"))
        ChatCache.saveSessions([])
        ChatCache.drain()

        ChatCache.purge(host: scope.host)
        XCTAssertTrue(ChatCache.loadMessages(for: "chat-a").isEmpty)
        ChatCache.activate(other)
        XCTAssertFalse(ChatCache.loadMessages(for: "chat-b").isEmpty)
    }

    func testOneUnreadableHostDoesNotDropTheList() throws {
        let good = CompanionHost(name: "Studio", baseURL: "https://studio.example.test:8790", fingerprint: "ab")
        let goodJSON = String(decoding: try JSONEncoder().encode(good), as: UTF8.self)
        let data = Data(#"[\#(goodJSON),{"id":"not-a-uuid","name":3}]"#.utf8)
        XCTAssertEqual(HostStore.decodeHosts(data), [good])
    }

    func testANonListPayloadReadsAsNothing() {
        XCTAssertNil(HostStore.decodeHosts(Data(#"{"hosts":[]}"#.utf8)))
    }

    func testPairingFactsShowTheAddressAndAShortFingerprint() {
        let fingerprint = String(repeating: "ab12cd34", count: 8)
        let link = "mokun-companion://pair?url=https%3A%2F%2F203.0.113.9%3A8790&code=x&fp=\(fingerprint)&exp=4102444800000"
        let facts = PairingFacts(link: link)
        XCTAssertEqual(facts?.address, "203.0.113.9:8790")
        XCTAssertEqual(facts?.fingerprint, "AB12 CD34 AB12 CD34")
        XCTAssertNil(PairingFacts(link: "https://example.test"))
    }
}
