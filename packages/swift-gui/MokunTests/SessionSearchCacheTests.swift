import XCTest
@testable import Mokun

@MainActor
final class SessionSearchCacheTests: XCTestCase {
    func testStandardizedRootIsStableAcrossRepeatedCalls() {
        for _ in 0..<3 {
            XCTAssertEqual(SessionListCatalog.standardizedRoot("/tmp/mokun-fixture/a/../b/"), "/tmp/mokun-fixture/b")
        }
        let sessions = [
            SessionSummary(id: "in", title: nil, updatedAt: 1, messageCount: nil, projectName: nil, workspaceRoot: "/tmp/mokun-fixture/x/../b"),
            SessionSummary(id: "out", title: nil, updatedAt: 1, messageCount: nil, projectName: nil, workspaceRoot: "/tmp/mokun-fixture/c"),
        ]
        let kept = SessionListCatalog.scoped(sessions, workspaceRoot: "/tmp/mokun-fixture/b", liveSessionId: "live")
        XCTAssertEqual(kept.map(\.id), ["in"])
    }
}
