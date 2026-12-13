import XCTest
@testable import MokunCompanion

/// Bounded transcript cache and the saved-host list's tolerance for one bad entry.
final class CompanionCacheAndHostStoreTests: XCTestCase {
    func testEvictionKeepsTheNewestFiles() {
        let now = Date()
        let files = (0..<5).map { (name: "chat-\($0).json", modified: now.addingTimeInterval(Double($0) * 10)) }
        XCTAssertEqual(Set(ChatCache.evictionVictims(files, keep: 3)), ["chat-0.json", "chat-1.json"])
        XCTAssertEqual(ChatCache.evictionVictims(files, keep: 5), [])
        XCTAssertEqual(ChatCache.evictionVictims(files, keep: 0).count, 5)
    }

    func testEvictingADirectoryRemovesTheOldestOnDisk() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("cache-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        for index in 0..<4 {
            let url = dir.appendingPathComponent("chat-\(index).json")
            try Data("[]".utf8).write(to: url)
            try FileManager.default.setAttributes(
                [.modificationDate: Date(timeIntervalSince1970: 1_000 + Double(index))], ofItemAtPath: url.path)
        }
        ChatCache.evictOldTranscripts(in: dir, keeping: 2)
        let left = try FileManager.default.contentsOfDirectory(atPath: dir.path).sorted()
        XCTAssertEqual(left, ["chat-2.json", "chat-3.json"])
    }

    func testPurgeAllForgetsListAndTranscripts() throws {
        let sessionId = "purge-\(UUID().uuidString)"
        let message = try JSONDecoder().decode(
            ChatMessage.self, from: Data(#"{"id":"m1","role":"user","text":"hello"}"#.utf8))
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [message], sessionId: sessionId))
        XCTAssertFalse(ChatCache.loadMessages(for: sessionId).isEmpty)
        ChatCache.purgeAll()
        XCTAssertTrue(ChatCache.loadMessages(for: sessionId).isEmpty)
        XCTAssertTrue(ChatCache.loadSessions().isEmpty)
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
