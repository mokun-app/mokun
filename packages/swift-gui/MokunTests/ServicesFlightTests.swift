import XCTest
@testable import Mokun

@MainActor
private final class CommitLog {
    var stored = ""
    var commits = 0
    func commit(_ value: String) {
        stored = value
        commits += 1
    }
}

@MainActor
final class ServicesFlightTests: XCTestCase {
    private func slow(_ value: String, ms: UInt64) -> @Sendable () async throws -> String {
        { try await Task.sleep(nanoseconds: ms * 1_000_000); return value }
    }

    func testAWriteDuringAFlightKeepsTheOlderResultFromCommitting() async throws {
        let cache = SingleFlightCache<String>()
        let log = CommitLog()
        let fetchOlder = slow("before-write", ms: 80)
        let older = Task { try await cache.run(fetchOlder, commit: { log.commit($0) }) }
        try await Task.sleep(nanoseconds: 20_000_000)
        cache.invalidate()
        let newer = try await cache.run(slow("after-write", ms: 5), commit: { log.commit($0) })
        _ = try await older.value
        XCTAssertEqual(newer, "after-write")
        XCTAssertEqual(log.stored, "after-write", "the pre-write GET finished last and must not overwrite")
    }

    func testAnotherKeyDoesNotJoinNorOverwrite() async throws {
        let cache = SingleFlightCache<String>()
        let log = CommitLog()
        let fetchA = slow("a", ms: 80)
        let first = Task { try await cache.run(key: "root-a", fetchA, commit: { log.commit($0) }) }
        try await Task.sleep(nanoseconds: 20_000_000)
        let second = try await cache.run(key: "root-b", slow("b", ms: 5), commit: { log.commit($0) })
        _ = try await first.value
        XCTAssertEqual(second, "b")
        XCTAssertEqual(log.stored, "b")
    }

    func testSameKeyStillJoinsTheFlight() async throws {
        let cache = SingleFlightCache<String>()
        let log = CommitLog()
        let fetchX = slow("x", ms: 40)
        let fetchY = slow("y", ms: 40)
        let a = Task { try await cache.run(key: 1, fetchX, commit: { log.commit($0) }) }
        let b = Task { try await cache.run(key: 1, fetchY, commit: { log.commit($0) }) }
        let results = try await [a.value, b.value]
        XCTAssertEqual(results, ["x", "x"])
        XCTAssertEqual(log.commits, 1)
    }

    func testWriteMethodsNameTheCachesTheyStale() {
        XCTAssertEqual(PanelCacheDomain.affected(byWrite: "updateSettings"), [.settings])
        XCTAssertEqual(PanelCacheDomain.affected(byWrite: "deleteSkill"), [.skills])
        XCTAssertEqual(PanelCacheDomain.affected(byWrite: "updateMemory"), [.memories])
        XCTAssertEqual(PanelCacheDomain.affected(byWrite: "toggleMcpServer"), [.mcp])
        XCTAssertEqual(PanelCacheDomain.affected(byWrite: "setSkillEnabled"), [.skills])
        XCTAssertTrue(PanelCacheDomain.affected(byWrite: "listSkills").isEmpty)
    }
}
