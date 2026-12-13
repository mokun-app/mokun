import XCTest
@testable import Mokun

/// The working-folder profile of the explorer: how the runtime's status becomes
/// row decorations, which path an undo takes, what a click opens.
@MainActor
final class WorkingFolderExplorerTests: XCTestCase {
    private func change(_ path: String, _ kind: WorkingFolderChange.Kind) -> WorkingFolderChange {
        WorkingFolderChange(path: path, kind: kind, runId: "run-1", undoPath: "/folder/" + path)
    }

    // MARK: - Decorations

    func testCreatedAndModifiedChangesDecorateFilesAndDeletionsDoNot() {
        let decorations = ExplorerDecorations.chat([
            change("a/new.md", .created),
            change("a/b/edited.ts", .modified),
            change("gone.txt", .deleted)
        ])
        XCTAssertEqual(decorations, ["a/new.md": .created, "a/b/edited.ts": .changed])
    }

    func testFoldersRollUpTheStrongestChange() {
        let folders = ExplorerDecorations.folderRollUp(ExplorerDecorations.chat([
            change("a/new.md", .created),
            change("a/b/edited.ts", .modified),
            change("c/only-new.md", .created)
        ]))
        XCTAssertEqual(folders["a"], .changed)
        XCTAssertEqual(folders["a/b"], .changed)
        XCTAssertEqual(folders["c"], .created)
        XCTAssertNil(folders["d"])
    }

    func testChatDecorationsCarryTheirOwnWordsAndNoGitLetters() {
        XCTAssertNil(ExplorerDecoration.created.gitStatus)
        XCTAssertEqual(ExplorerDecoration.created.fileHelp, "Created in this chat")
        XCTAssertEqual(ExplorerDecoration.changed.fileHelp, "Changed in this chat")
        XCTAssertEqual(ExplorerDecoration.git(.modified).badge, "M", "code mode keeps its letters")
        XCTAssertNil(ExplorerDecoration.git(.modified).fileHelp)
        XCTAssertTrue(ExplorerDecoration.created.marksRow)
        XCTAssertFalse(ExplorerDecoration.git(.ignored).marksRow)
    }

    // MARK: - Profile

    func testUndoUsesTheCheckpointPathOnlyInAWorkingFolder() {
        let result = WorkspaceFileOperationResult(
            success: true, error: nil, path: "src/a.ts", runId: "run-1", undoPath: "/folder/src/a.ts"
        )
        XCTAssertEqual(ExplorerProfile.workspace.undoPath(of: result), "src/a.ts")
        XCTAssertEqual(ExplorerProfile.workingFolder.undoPath(of: result), "/folder/src/a.ts")
        let noUndo = WorkspaceFileOperationResult(success: true, error: nil, path: "src/a.ts", runId: "run-1")
        XCTAssertNil(ExplorerProfile.workingFolder.undoPath(of: noUndo), "no undo point, no Undo offered")
    }

    func testProfilesKeepGitEditorAndExpansionApart() {
        XCTAssertEqual(ExplorerProfile.workspace.wireRoot.rawValue, "workspace")
        XCTAssertEqual(ExplorerProfile.workingFolder.wireRoot.rawValue, "working-folder")
        XCTAssertTrue(ExplorerProfile.workspace.usesGit && ExplorerProfile.workspace.usesEditor)
        XCTAssertFalse(ExplorerProfile.workingFolder.usesGit || ExplorerProfile.workingFolder.usesEditor)
        XCTAssertEqual(ExplorerProfile.workspace.expansionKey(for: "/p"), "mokun.explorer.expanded./p")
        XCTAssertNotEqual(
            ExplorerProfile.workspace.expansionKey(for: "/p"),
            ExplorerProfile.workingFolder.expansionKey(for: "/p")
        )
    }

    // MARK: - Status

    func testStatusParsesTheRuntimeShape() {
        let status = WorkingFolderStatus.parse([
            "success": true,
            "root": "/folder",
            "access": "read",
            "truncated": true,
            "changes": [
                ["path": "a.md", "change": "created", "runId": "r1", "undoPath": "/folder/a.md"],
                ["path": "b.md", "change": "deleted", "runId": "r2", "undoPath": "/folder/b.md"],
                ["path": "bad", "change": "renamed", "runId": "r3", "undoPath": "/folder/bad"]
            ]
        ])
        XCTAssertEqual(status.root, "/folder")
        XCTAssertEqual(status.access, .read)
        XCTAssertFalse(status.isWritable)
        XCTAssertTrue(status.truncated)
        XCTAssertEqual(status.changes.map(\.path), ["a.md", "b.md"], "an unknown change kind is dropped")
        XCTAssertEqual(status.presentChanges.map(\.path), ["a.md"])
    }

    func testNoAnswerYetAllowsNoChanges() {
        XCTAssertFalse(WorkingFolderStatus().isWritable)
        XCTAssertTrue(WorkingFolderStatus.parse(["success": true, "access": "write"]).isWritable)
    }

    func testOnlyPathsThatWereNotThereBeforeAreNew() {
        let changes = [change("old.md", .modified), change("fresh.md", .created)]
        XCTAssertEqual(WorkingFolderStatusModel.arrivals(known: ["old.md"], in: changes), ["fresh.md"])
        XCTAssertEqual(WorkingFolderStatusModel.arrivals(known: nil, in: changes), [], "the first look is a baseline")
    }

    // MARK: - Opening

    func testCanvasOpensWhatItRendersAndTheDefaultAppTheRest() {
        XCTAssertEqual(WorkingFolderOpenTarget.forFile(at: "/folder/page.html"), .canvas)
        XCTAssertEqual(WorkingFolderOpenTarget.forFile(at: "/folder/notes.md"), .canvas)
        XCTAssertEqual(WorkingFolderOpenTarget.forFile(at: "/folder/archive.zip"), .defaultApp)
    }

    func testAbsolutePathsMapIntoTheFolder() {
        XCTAssertEqual(ExplorerTreeModel.relativePath(of: "/folder/a/b.md", under: "/folder"), "a/b.md")
        XCTAssertNil(ExplorerTreeModel.relativePath(of: "/folder", under: "/folder"))
        XCTAssertNil(ExplorerTreeModel.relativePath(of: "/folder-two/a.md", under: "/folder"))
        XCTAssertNil(ExplorerTreeModel.relativePath(of: "/elsewhere/a.md", under: "/folder"))
    }
}
