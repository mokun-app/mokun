import XCTest
@testable import MokunGUIKit

final class DiffStatsPlaneTests: XCTestCase {
    func testDeferredSkipsLegacyWalk() {
        let stats = DiffStatsPlane.resolveRailStats(
            toolName: "workspace_edit",
            textDeferred: true,
            presentationAdditions: nil,
            presentationDeletions: nil,
            iconIsWrite: true,
            legacyLineCounts: { (9, 3) }
        )
        XCTAssertNil(stats.additions)
        XCTAssertNil(stats.deletions)
    }

    func testScalarsWinOverLegacy() {
        let stats = DiffStatsPlane.resolveRailStats(
            toolName: "workspace_edit",
            textDeferred: false,
            presentationAdditions: 2,
            presentationDeletions: 1,
            iconIsWrite: true,
            legacyLineCounts: { (99, 99) }
        )
        XCTAssertEqual(stats.additions, 2)
        XCTAssertEqual(stats.deletions, 1)
    }

    func testIsDiffStatToolAllowlist() {
        XCTAssertTrue(DiffStatsPlane.isDiffStatTool("workspace_edit"))
        XCTAssertFalse(DiffStatsPlane.isDiffStatTool("browser_navigate"))
    }
}
