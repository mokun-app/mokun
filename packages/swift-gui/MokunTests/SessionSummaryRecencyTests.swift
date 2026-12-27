import XCTest
@testable import Mokun

final class SessionSummaryRecencyTests: XCTestCase {
    func testSidebarOrderPutsNewestFirst() {
        let older = summary(id: "old", updatedAt: 1_700_000_000_000)
        let newer = summary(id: "new", updatedAt: 1_800_000_000_000)
        let mid = summary(id: "mid", updatedAt: 1_750_000_000_000)

        let sorted = SessionListCatalog.sortedForSidebar([older, newer, mid])
        XCTAssertEqual(sorted.map(\.id), ["new", "mid", "old"])
    }

    func testSidebarOrderNormalizesSecondsAgainstMilliseconds() {
        // Legacy Swift synthetic used epoch seconds; runtime uses ms.
        // A "just now" seconds stamp must still outrank an older ms stamp.
        let legacySecondsNow = summary(id: "active", updatedAt: 1_784_816_830)
        let olderMs = summary(id: "older", updatedAt: 1_784_800_000_000)

        let sorted = SessionListCatalog.sortedForSidebar([olderMs, legacySecondsNow])
        XCTAssertEqual(sorted.map(\.id), ["active", "older"])
    }

    func testTouchingRecencyBumpsToTop() {
        let a = summary(id: "a", updatedAt: 1_700_000_000_000)
        let b = summary(id: "b", updatedAt: 1_800_000_000_000)
        let bumped = a.touchingRecency(now: 1_900_000_000_000)

        let sorted = SessionListCatalog.sortedForSidebar([bumped, b])
        XCTAssertEqual(sorted.map(\.id), ["a", "b"])
    }

    private func summary(id: String, updatedAt: TimeInterval) -> SessionSummary {
        SessionSummary(
            id: id,
            title: id,
            updatedAt: updatedAt,
            messageCount: 1,
            projectName: nil,
            workspaceRoot: nil
        )
    }
}
