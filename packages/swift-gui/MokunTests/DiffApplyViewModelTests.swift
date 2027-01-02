import MokunGUIKit
import XCTest
@testable import Mokun

final class DiffApplyViewModelTests: XCTestCase {
    func testRelativePathPassthroughForWorkspaceRelative() {
        let relative = DiffApplyPlane.relativePathForEditor(
            filePath: "src/App.swift",
            workspaceRoot: "/Users/me/proj"
        )
        XCTAssertEqual(relative, "src/App.swift")
    }

    func testRelativePathStripsWorkspacePrefix() {
        let relative = DiffApplyPlane.relativePathForEditor(
            filePath: "/Users/me/proj/src/App.swift",
            workspaceRoot: "/Users/me/proj"
        )
        XCTAssertEqual(relative, "src/App.swift")
    }

    func testAbsolutePathOutsideWorkspaceRejected() {
        let relative = DiffApplyPlane.relativePathForEditor(
            filePath: "/tmp/other/App.swift",
            workspaceRoot: "/Users/me/proj"
        )
        XCTAssertNil(relative)
    }

    func testVisibleFilesDropsReverted() {
        let summary = TurnFilesChangedSummary(
            files: [
                TurnFilesChangedFile(path: "a.swift", displayName: "a.swift", additions: 1, deletions: 0),
                TurnFilesChangedFile(path: "b.swift", displayName: "b.swift", additions: 2, deletions: 1)
            ],
            totalAdditions: 3,
            totalDeletions: 1
        )
        let visible = DiffApplyPlane.visibleFiles(summary: summary, revertedPaths: ["a.swift"])
        XCTAssertEqual(visible.map(\.path), ["b.swift"])
    }

    func testHeaderTitleReflectsUndoCount() {
        XCTAssertEqual(DiffApplyPlane.headerTitle(visibleCount: 1, revertedCount: 0), "1 file changed")
        XCTAssertEqual(DiffApplyPlane.headerTitle(visibleCount: 2, revertedCount: 1), "2 files changed · 1 undone")
        XCTAssertEqual(DiffApplyPlane.headerTitle(visibleCount: 0, revertedCount: 1), "1 file changed · Undone")
        XCTAssertEqual(DiffApplyPlane.headerTitle(visibleCount: 0, revertedCount: 1, stashedCount: 1), "1 file changed · Stashed")
    }
}
