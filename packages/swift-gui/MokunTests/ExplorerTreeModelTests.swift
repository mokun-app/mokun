import SwiftUI
import XCTest
@testable import Mokun

final class ExplorerTreeModelTests: XCTestCase {
    private func dir(_ path: String) -> WorkspaceFileNode {
        WorkspaceFileNode(id: path, name: ExplorerTreeModel.name(of: path), relativePath: path, isDirectory: true)
    }

    private func file(_ path: String) -> WorkspaceFileNode {
        WorkspaceFileNode(id: path, name: ExplorerTreeModel.name(of: path), relativePath: path, isDirectory: false)
    }

    private var children: [String: [WorkspaceFileNode]] {
        [
            "": [dir("src"), dir("docs"), file("README.md")],
            "src": [dir("src/agent"), file("src/index.ts")],
            "src/agent": [file("src/agent/loop.ts")],
            "docs": [file("docs/guide.md")]
        ]
    }

    // MARK: - Flatten

    func testFlattenShowsOnlyExpandedSubtrees() {
        let rows = ExplorerTreeModel.flatten(children: children, expanded: ["src"])
        XCTAssertEqual(rows.map(\.id), ["src", "src/agent", "src/index.ts", "docs", "README.md"])
        XCTAssertEqual(rows.map(\.depth), [0, 1, 1, 0, 0])
        XCTAssertTrue(rows[0].isExpanded)
        XCTAssertFalse(rows[1].isExpanded)
    }

    func testExpandedFolderWithoutListingShowsNoChildren() {
        let rows = ExplorerTreeModel.flatten(children: ["": [dir("a")]], expanded: ["a"])
        XCTAssertEqual(rows.map(\.id), ["a"])
    }

    func testInsertionIndexPlacesNewEntryUnderItsFolder() {
        let rows = ExplorerTreeModel.flatten(children: children, expanded: ["src"])
        XCTAssertEqual(ExplorerTreeModel.insertionIndex(forNewEntryIn: "src", rows: rows), 0)
        XCTAssertEqual(ExplorerTreeModel.insertionIndex(forNewEntryIn: "", rows: rows), -1)
    }

    // MARK: - Paths

    func testPathAlgebra() {
        XCTAssertEqual(ExplorerTreeModel.parentPath(of: "a/b/c.ts"), "a/b")
        XCTAssertEqual(ExplorerTreeModel.parentPath(of: "c.ts"), "")
        XCTAssertEqual(ExplorerTreeModel.join("", "x"), "x")
        XCTAssertEqual(ExplorerTreeModel.join("a", "x"), "a/x")
        XCTAssertEqual(ExplorerTreeModel.ancestors(of: "a/b/c.ts"), ["a", "a/b"])
        XCTAssertTrue(ExplorerTreeModel.isSameOrDescendant("a/b", of: "a"))
        XCTAssertFalse(ExplorerTreeModel.isSameOrDescendant("ab", of: "a"))
    }

    func testRemapFollowsMovedFoldersOnly() {
        XCTAssertEqual(ExplorerTreeModel.remap("src/a.ts", from: "src", to: "lib"), "lib/a.ts")
        XCTAssertEqual(ExplorerTreeModel.remap("src", from: "src", to: "lib"), "lib")
        XCTAssertNil(ExplorerTreeModel.remap("srcx/a.ts", from: "src", to: "lib"))
    }

    func testMoveDestinationRefusesNoOpsAndSelfNesting() {
        XCTAssertEqual(ExplorerTreeModel.moveDestination(of: "src/a.ts", into: "docs"), "docs/a.ts")
        XCTAssertEqual(ExplorerTreeModel.moveDestination(of: "src/a.ts", into: ""), "a.ts")
        XCTAssertNil(ExplorerTreeModel.moveDestination(of: "src/a.ts", into: "src"), "same folder is a no-op")
        XCTAssertNil(ExplorerTreeModel.moveDestination(of: "src", into: "src/agent"), "a folder cannot enter itself")
        XCTAssertEqual(ExplorerTreeModel.dropFolder(for: file("src/a.ts")), "src")
        XCTAssertEqual(ExplorerTreeModel.dropFolder(for: dir("docs")), "docs")
    }

    func testRenameSelectionSkipsExtension() {
        XCTAssertEqual(ExplorerTreeModel.renameSelection(for: "index.test.ts"), NSRange(location: 0, length: 10))
        XCTAssertEqual(ExplorerTreeModel.renameSelection(for: "Makefile"), NSRange(location: 0, length: 8))
        XCTAssertEqual(ExplorerTreeModel.renameSelection(for: ".env"), NSRange(location: 0, length: 4))
    }

    // MARK: - Validation

    func testValidateName() {
        XCTAssertNotNil(ExplorerTreeModel.validateName("  ", siblings: []))
        XCTAssertNotNil(ExplorerTreeModel.validateName("..", siblings: []))
        XCTAssertNotNil(ExplorerTreeModel.validateName("/abs", siblings: []))
        XCTAssertNotNil(ExplorerTreeModel.validateName("a/../b", siblings: []))
        XCTAssertNotNil(ExplorerTreeModel.validateName("README.md", siblings: ["readme.md"]), "case-insensitive clash")
        XCTAssertNil(ExplorerTreeModel.validateName("new.ts", siblings: ["old.ts"]))
        XCTAssertNil(ExplorerTreeModel.validateName("components/Button.tsx", siblings: []), "nested create is allowed")
        XCTAssertNil(ExplorerTreeModel.validateName("Readme.md", siblings: ["readme.md"], current: "readme.md"), "case-only rename")
    }

    // MARK: - Git roll-up

    func testFolderStatusTakesTheStrongestDescendant() {
        let statuses: [String: GitPathStatus] = [
            "src/agent/loop.ts": .modified,
            "src/new.ts": .untracked,
            "build/out.js": .ignored
        ]
        let folders = ExplorerDecorations.folderRollUp(ExplorerDecorations.git(statuses))
        XCTAssertEqual(folders["src"], .git(.modified))
        XCTAssertEqual(folders["src/agent"], .git(.modified))
        XCTAssertNil(folders["build"], "ignored files never mark a folder")
    }

    // MARK: - Keyboard

    func testMoveSelectionClampsAndStartsAtEdges() {
        let rows = ExplorerTreeModel.flatten(children: children, expanded: [])
        XCTAssertEqual(ExplorerTreeModel.moved(from: nil, by: 1, in: rows), "src")
        XCTAssertEqual(ExplorerTreeModel.moved(from: nil, by: -1, in: rows), "README.md")
        XCTAssertEqual(ExplorerTreeModel.moved(from: "docs", by: 5, in: rows), "README.md")
        XCTAssertEqual(ExplorerTreeModel.moved(from: "docs", by: -5, in: rows), "src")
    }

    func testTypeAheadStepsAndRefines() {
        let rows = ExplorerTreeModel.flatten(children: children, expanded: ["src"])
        XCTAssertEqual(ExplorerTreeModel.typeAheadMatch(prefix: "s", after: nil, in: rows), "src")
        XCTAssertEqual(ExplorerTreeModel.typeAheadMatch(prefix: "r", after: "src", in: rows), "README.md")
        XCTAssertEqual(ExplorerTreeModel.typeAheadMatch(prefix: "in", after: "src/agent", in: rows), "src/index.ts")
        XCTAssertNil(ExplorerTreeModel.typeAheadMatch(prefix: "zzz", after: nil, in: rows))
    }

    // MARK: - Quick open

    func testQuickOpenParsesLineSuffix() {
        XCTAssertEqual(QuickOpenQuery.parse("app.ts:42").query, "app.ts")
        XCTAssertEqual(QuickOpenQuery.parse("app.ts:42").line, 42)
        for reference in ["app.ts:42:7", "app.ts:42-58"] {
            XCTAssertEqual(QuickOpenQuery.parse(reference).query, "app.ts")
            XCTAssertEqual(QuickOpenQuery.parse(reference).line, 42)
        }
        XCTAssertNil(QuickOpenQuery.parse("app.ts:").line)
        XCTAssertNil(QuickOpenQuery.parse("C:foo").line)
        XCTAssertEqual(QuickOpenQuery.parse("  src ").query, "src")
    }

    // MARK: - Key commands

    func testKeyCommandsFollowIDEConventions() {
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: .downArrow, modifiers: [], characters: ""), .move(1))
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: .leftArrow, modifiers: [], characters: ""), .collapseOrAscend)
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: .return, modifiers: [], characters: "\r"), .openPinned)
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: .space, modifiers: [], characters: " "), .preview)
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: .delete, modifiers: .command, characters: ""), .delete)
        XCTAssertNil(ExplorerKeyCommand.resolve(key: .delete, modifiers: [], characters: ""), "plain backspace never deletes files")
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: KeyEquivalent("\u{F705}"), modifiers: [], characters: "\u{F705}"), .rename)
        XCTAssertEqual(ExplorerKeyCommand.resolve(key: KeyEquivalent("r"), modifiers: [], characters: "r"), .typeAhead("r"))
        XCTAssertNil(ExplorerKeyCommand.resolve(key: KeyEquivalent("r"), modifiers: .command, characters: "r"), "shortcuts pass through")
    }
}
