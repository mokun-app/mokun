import XCTest
@testable import MokunCompanion

/// Points the cache at a temporary folder with one active Mac, and restores the real locations.
struct OfflineTestScope {
    let base: URL
    let legacy: URL
    let host = UUID()
    private let savedBase = ChatCache.baseDirectory
    private let savedLegacy = ChatCache.legacyDirectory
    private let savedHost = ChatCache.activeHost

    init() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("offline-\(UUID().uuidString)")
        base = root.appendingPathComponent("base")
        legacy = root.appendingPathComponent("legacy")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        ChatCache.baseDirectory = base
        ChatCache.legacyDirectory = legacy
        ChatCache.activate(host)
    }

    func end() {
        ChatCache.drain()
        ChatCache.baseDirectory = savedBase
        ChatCache.legacyDirectory = savedLegacy
        ChatCache.activate(savedHost)
        try? FileManager.default.removeItem(at: base.deletingLastPathComponent())
    }
}

func offlineMessage(_ id: String, _ text: String) throws -> ChatMessage {
    try JSONDecoder().decode(ChatMessage.self, from: Data(#"{"id":"\#(id)","role":"user","text":"\#(text)"}"#.utf8))
}

/// The durable store: budget with least-recently-used eviction, protection, keying by Mac, migration.
final class CompanionOfflineStoreTests: XCTestCase {
    private func entry(_ path: String, _ bytes: Int, _ age: TimeInterval) -> OfflineStore.Entry {
        .init(path: path, bytes: bytes, modified: Date(timeIntervalSince1970: 1_000 + age))
    }

    func testVictimsAreTheLeastRecentlyUsedUntilTheBudgetFits() {
        let files = [entry("a", 40, 0), entry("b", 40, 10), entry("c", 40, 20)]
        XCTAssertEqual(OfflineStore.victims(files, budget: 100), ["a"])
        XCTAssertEqual(OfflineStore.victims(files, budget: 50), ["a", "b"])
        XCTAssertEqual(OfflineStore.victims(files, budget: 120), [])
    }

    func testStateFilesSurviveEviction() {
        let files = [entry("outbox.json", 90, 0), entry("messages/a.json", 40, 10)]
        XCTAssertEqual(OfflineStore.victims(files, budget: 10), ["messages/a.json"])
    }

    func testWritingBeyondTheBudgetDropsTheOldestFileOnDisk() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = OfflineStore(root: root, budget: 25)
        store.prepare()
        store.write(Data(count: 10), to: "messages/old.json")
        try FileManager.default.setAttributes(
            [.modificationDate: Date(timeIntervalSince1970: 1)],
            ofItemAtPath: root.appendingPathComponent("messages/old.json").path)
        store.write(Data(count: 10), to: "messages/mid.json")
        store.write(Data(count: 10), to: "turns/s/t.json")
        XCTAssertFalse(store.exists("messages/old.json"))
        XCTAssertTrue(store.exists("messages/mid.json"))
        XCTAssertTrue(store.exists("turns/s/t.json"))
        XCTAssertLessThanOrEqual(store.totalBytes(), 25)
    }

    func testReadingKeepsAFileAlive() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = OfflineStore(root: root, budget: 25)
        store.prepare()
        store.write(Data(count: 10), to: "a.json")
        try FileManager.default.setAttributes(
            [.modificationDate: Date(timeIntervalSince1970: 1)], ofItemAtPath: root.appendingPathComponent("a.json").path)
        store.write(Data(count: 10), to: "b.json")
        try FileManager.default.setAttributes(
            [.modificationDate: Date(timeIntervalSince1970: 2)], ofItemAtPath: root.appendingPathComponent("b.json").path)
        _ = store.read("a.json")
        store.write(Data(count: 10), to: "c.json")
        XCTAssertTrue(store.exists("a.json"))
        XCTAssertFalse(store.exists("b.json"))
    }

    func testReadingDoesNotMakeAFileNewer() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = OfflineStore(root: root)
        store.prepare()
        store.write(Data(count: 10), to: "a.json")
        let written = Date(timeIntervalSince1970: 1_000_000)
        try FileManager.default.setAttributes(
            [.creationDate: written, .modificationDate: written],
            ofItemAtPath: root.appendingPathComponent("a.json").path)
        _ = store.read("a.json")
        XCTAssertEqual(store.writtenAt("a.json"), written)
        store.write(Data(count: 10), to: "a.json")
        XCTAssertGreaterThan(try XCTUnwrap(store.writtenAt("a.json")), written)
    }

    func testTheFolderIsExcludedFromBackup() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("store-\(UUID().uuidString)")
        defer { try? FileManager.default.removeItem(at: root) }
        let store = OfflineStore(root: root)
        store.prepare()
        XCTAssertEqual(try root.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
    }

    func testTranscriptKeepsItsPlanAndReadsTheOldBareArray() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let todos = [CompanionTodo(id: "t1", content: "Write the outline", status: "in_progress")]
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [try offlineMessage("m1", "hi")], sessionId: "s1", todos: todos))
        let cached = ChatCache.loadTranscript(for: "s1")
        XCTAssertEqual(cached?.todos, todos)
        XCTAssertEqual(cached?.messages.first?.text, "hi")

        let bare = try JSONEncoder().encode([try offlineMessage("m2", "old")])
        ChatCache.store()?.write(bare, to: ChatCache.Paths.transcript("s2"))
        XCTAssertEqual(ChatCache.loadTranscript(for: "s2")?.messages.first?.text, "old")
        XCTAssertNil(ChatCache.loadTranscript(for: "s2")?.todos)
    }

    func testTwoMacsNeverMix() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [try offlineMessage("m1", "studio")], sessionId: "same-id"))
        ChatCache.activate(UUID())
        XCTAssertTrue(ChatCache.loadMessages(for: "same-id").isEmpty)
        ChatCache.activate(scope.host)
        XCTAssertEqual(ChatCache.loadMessages(for: "same-id").first?.text, "studio")
    }

    func testTheOldUnkeyedCacheMovesToTheFirstMacOnce() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let messages = scope.legacy.appendingPathComponent("messages")
        try FileManager.default.createDirectory(at: messages, withIntermediateDirectories: true)
        try JSONEncoder().encode([try offlineMessage("m1", "from before")])
            .write(to: messages.appendingPathComponent("legacy-chat.json"))
        try Data("[]".utf8).write(to: scope.legacy.appendingPathComponent("sessions.json"))

        ChatCache.activate(scope.host)
        XCTAssertEqual(ChatCache.loadMessages(for: "legacy-chat").first?.text, "from before")
        XCTAssertFalse(FileManager.default.fileExists(atPath: scope.legacy.path), "migrated once, then gone")

        ChatCache.activate(UUID())
        XCTAssertTrue(ChatCache.loadMessages(for: "legacy-chat").isEmpty, "a second Mac does not inherit it")
    }

    func testActivityDataRoundTripsOffline() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        ChatCache.saveFullText("The whole answer.", sessionId: "s1", messageId: "m1")
        ChatCache.saveStepBodies(.init(output: "ok", failure: nil), sessionId: "s1", messageId: "m2")
        ChatCache.saveImage(Data([1, 2, 3]), key: "art|s1|plot.png")
        ChatCache.drain()
        XCTAssertEqual(ChatCache.loadFullText(sessionId: "s1", messageId: "m1"), "The whole answer.")
        XCTAssertEqual(ChatCache.loadStepBodies(sessionId: "s1", messageId: "m2")?.output, "ok")
        XCTAssertEqual(ChatCache.loadImage(key: "art|s1|plot.png"), Data([1, 2, 3]))
    }
}
