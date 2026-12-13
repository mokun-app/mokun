import XCTest
@testable import MokunCompanion

/// Session filing on the phone: rows decode `archivedAt` / `pinnedAt` (absent on
/// older runtimes = unfiled) and project grouping keeps the runtime's order.
@MainActor
final class CompanionSessionFilingTests: XCTestCase {
    private func rows(_ json: String) throws -> [SessionSummary] {
        try JSONDecoder().decode([SessionSummary].self, from: Data(json.utf8))
    }

    func testFilingFieldsDecodeAndDefaultToUnfiled() throws {
        let decoded = try rows(#"""
        [{"id":"a","updatedAt":1,"pinnedAt":5},
         {"id":"b","updatedAt":2,"archivedAt":7},
         {"id":"c","updatedAt":3}]
        """#)
        XCTAssertEqual(decoded.map(\.isPinned), [true, false, false])
        XCTAssertEqual(decoded.map(\.isArchived), [false, true, false])
    }

    func testProjectGroupsKeepTheRuntimeOrder() throws {
        let api = CompanionAPI()
        // Runtime order: pinned (older), recent, archived (newest updatedAt).
        api.sessions = try rows(#"""
        [{"id":"pinned","updatedAt":1,"pinnedAt":5,"projectId":"p","projectName":"P"},
         {"id":"recent","updatedAt":8,"projectId":"p","projectName":"P"},
         {"id":"filed","updatedAt":9,"archivedAt":3,"projectId":"p","projectName":"P"}]
        """#)
        let group = try XCTUnwrap(api.projects.first { $0.id == "p" })
        XCTAssertEqual(group.sessions.map(\.id), ["pinned", "recent", "filed"])
    }
}
