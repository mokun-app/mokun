import XCTest
@testable import Mokun

/// Plays the runtime: performs the operation on disk and records it, so the
/// store's bookkeeping (undo, tab follow-up, expansion) can be asserted.
@MainActor
private final class FakeFileOperator: WorkspaceFileOperating {
    let root: URL
    private(set) var operations: [(WorkspaceFileOperationKind, String, String?)] = []
    private(set) var reverts: [(String, String)] = []
    private(set) var roots: [WorkspaceFileRoot] = []
    private(set) var searchRoots: [WorkspaceFileRoot] = []
    var failNext: String?

    init(root: URL) { self.root = root }

    func workspaceFileOperation(
        _ kind: WorkspaceFileOperationKind,
        path: String,
        newPath: String?,
        content: String?,
        root fileRoot: WorkspaceFileRoot
    ) async throws -> WorkspaceFileOperationResult {
        operations.append((kind, path, newPath))
        roots.append(fileRoot)
        if let failNext {
            self.failNext = nil
            return .init(success: false, error: failNext, path: nil, runId: nil)
        }
        let fm = FileManager.default
        let source = root.appendingPathComponent(path)
        switch kind {
        case .createFile:
            try fm.createDirectory(at: source.deletingLastPathComponent(), withIntermediateDirectories: true)
            try (content ?? "").write(to: source, atomically: true, encoding: .utf8)
        case .createFolder:
            try fm.createDirectory(at: source, withIntermediateDirectories: true)
        case .rename:
            let target = root.appendingPathComponent(newPath ?? path)
            try fm.createDirectory(at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
            try fm.moveItem(at: source, to: target)
            return .init(success: true, error: nil, path: newPath, runId: "run-1")
        case .duplicate:
            try fm.copyItem(at: source, to: root.appendingPathComponent(newPath ?? path + " copy"))
        case .delete:
            try fm.removeItem(at: source)
        }
        // The runtime spells a working-folder undo differently from the folder-relative path.
        return .init(
            success: true, error: nil, path: path, runId: "run-1",
            undoPath: fileRoot == .workingFolder ? root.path + "/" + path : nil
        )
    }

    func revertCheckpointFile(runId: String, path: String) async throws -> Bool {
        reverts.append((runId, path))
        return true
    }

    func searchWorkspaceFiles(query: String, limit: Int, root fileRoot: WorkspaceFileRoot) async throws -> [WorkspaceFileSearchHit] {
        searchRoots.append(fileRoot)
        return [WorkspaceFileSearchHit(path: "src/app.ts", score: 1, positions: [4])]
    }
}

@MainActor
final class WorkspaceExplorerStoreTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        try await super.setUp()
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-explorer-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(
            at: root.appendingPathComponent("src/agent", isDirectory: true),
            withIntermediateDirectories: true
        )
        try "a".write(to: root.appendingPathComponent("src/app.ts"), atomically: true, encoding: .utf8)
        try "b".write(to: root.appendingPathComponent("README.md"), atomically: true, encoding: .utf8)
        UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.explorerExpanded(root: root.path, isWorkingFolder: false))
        UserDefaults.standard.removeObject(forKey: ExplorerProfile.workingFolder.expansionKey(for: root.path))
    }

    override func tearDown() async throws {
        UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.explorerExpanded(root: root.path, isWorkingFolder: false))
        UserDefaults.standard.removeObject(forKey: ExplorerProfile.workingFolder.expansionKey(for: root.path))
        try? FileManager.default.removeItem(at: root)
        try await super.tearDown()
    }

    private func makeStore() -> (WorkspaceExplorerStore, FakeFileOperator, WorkspaceEditorStore) {
        let store = WorkspaceExplorerStore()
        let fake = FakeFileOperator(root: root)
        let editor = WorkspaceEditorStore()
        store.fileOperator = fake
        store.editorStore = editor
        store.setWorkspace(root.path)
        return (store, fake, editor)
    }

    func testListsRootAndExpandsLazily() async {
        let (store, _, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        XCTAssertEqual(store.rows.map(\.id), ["src", "README.md"])

        store.expand("src")
        await waitUntil { store.rows.count > 2 }
        XCTAssertEqual(store.rows.map(\.id), ["src", "src/agent", "src/app.ts", "README.md"])
    }

    func testARootMacOSKeepsClosedIsReportedInsteadOfShownEmpty() async throws {
        let closed = root.appendingPathComponent("closed", isDirectory: true)
        try FileManager.default.createDirectory(at: closed, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: closed.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: closed.path) }
        let closedStore = WorkspaceExplorerStore()
        closedStore.setWorkspace(closed.path)
        await waitUntil { closedStore.rootMissing }
        XCTAssertTrue(closedStore.rootMissing)
    }

    func testACommitClearsTheGitMarksWithoutAFileChange() async throws {
        func git(_ arguments: String...) async throws {
            _ = try await InspectorProcess.run(
                HostGit.executable, ["-c", "user.name=T", "-c", "user.email=t@example.com"] + arguments, cwd: root.path, treatExitOneAsSuccess: false
            )
        }
        try await git("init", "-q")
        let (store, _, _) = makeStore()
        await waitUntil { store.decorations["README.md"] != nil }
        XCTAssertEqual(store.decorations["README.md"], .git(.untracked))

        try await git("add", ".")
        try await git("commit", "-q", "-m", "first")
        await store.refreshGitMarks()

        XCTAssertEqual(store.decorations, [:])
    }

    func testExpansionSurvivesAReopenOfTheWorkspace() async {
        let (store, _, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.expand("src")
        await waitUntil { store.rows.count > 2 }

        let reopened = WorkspaceExplorerStore()
        reopened.setWorkspace(root.path)
        await waitUntil { reopened.rows.count > 2 }
        XCTAssertTrue(reopened.rows.contains { $0.id == "src/app.ts" }, "expanded folders are remembered per workspace")
    }

    func testCreatingAFileRevealsAndOpensIt() async {
        let (store, fake, editor) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.beginNewEntry(folder: false, in: "src")
        await store.commitInlineEdit("new.ts")

        XCTAssertEqual(fake.operations.first?.0, .createFile)
        XCTAssertEqual(fake.operations.first?.1, "src/new.ts")
        XCTAssertNil(store.inlineEdit)
        XCTAssertEqual(store.selection, "src/new.ts")
        XCTAssertEqual(editor.activeTab?.relativePath, "src/new.ts")
        XCTAssertNotNil(store.lastUndo, "every operation offers Undo")
    }

    func testInvalidNameStaysInlineWithoutCallingTheRuntime() async {
        let (store, fake, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.beginNewEntry(folder: false, in: "")
        await store.commitInlineEdit("README.md")
        XCTAssertTrue(fake.operations.isEmpty)
        XCTAssertNotNil(store.inlineError)
        XCTAssertNotNil(store.inlineEdit)
    }

    func testMovingAFolderCarriesOpenTabsAndExpansion() async {
        let (store, fake, editor) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.expand("src")
        await waitUntil { store.rows.count > 2 }
        editor.openFile(workspaceRoot: root.path, relativePath: "src/app.ts")

        store.beginRename("src")
        await store.commitInlineEdit("lib")

        XCTAssertEqual(fake.operations.last?.0, .rename)
        XCTAssertEqual(fake.operations.last?.2, "lib")
        XCTAssertEqual(editor.activeTab?.relativePath, "lib/app.ts")
        XCTAssertTrue(store.expanded.contains("lib"))
    }

    func testUndoOfARenameMovesTheOpenTabBack() async {
        let (store, fake, editor) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.expand("src")
        await waitUntil { store.rows.count > 2 }
        editor.openFile(workspaceRoot: root.path, relativePath: "src/app.ts")
        store.beginRename("src")
        await store.commitInlineEdit("lib")
        XCTAssertEqual(editor.activeTab?.relativePath, "lib/app.ts")

        await store.undoLastOperation()
        XCTAssertEqual(editor.activeTab?.relativePath, "src/app.ts")
        XCTAssertEqual(fake.reverts.count, 1)
    }

    func testFolderExpandedDuringAReloadKeepsItsListing() async {
        let (store, _, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        store.reload()
        store.expand("src")
        await waitUntil { store.children["src"] != nil }
        await waitUntil { !store.isLoading }
        try? await Task.sleep(for: .milliseconds(150))
        XCTAssertTrue(store.expanded.contains("src"))
        XCTAssertNotNil(store.children["src"])
    }

    func testDeleteClosesCleanTabsAndUndoRevertsThroughTheRuntime() async throws {
        let (store, fake, editor) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        editor.openFile(workspaceRoot: root.path, relativePath: "README.md")

        await store.delete("README.md")
        XCTAssertTrue(editor.visibleTabs.isEmpty)
        let undo = try XCTUnwrap(store.lastUndo)
        XCTAssertEqual(undo.path, "README.md")

        await store.undoLastOperation()
        XCTAssertEqual(fake.reverts.first?.0, "run-1")
        XCTAssertEqual(fake.reverts.first?.1, "README.md")
        XCTAssertNil(store.lastUndo)
    }

    func testRuntimeRefusalSurfacesAsAnError() async {
        let (store, fake, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        fake.failNext = "Could not record an undo point"
        await store.duplicate("README.md")
        XCTAssertEqual(store.operationError, "Could not record an undo point")
        XCTAssertNil(store.lastUndo)
    }

    // MARK: - Working folder profile

    private func makeFolderStore() -> (WorkspaceExplorerStore, FakeFileOperator, WorkspaceEditorStore) {
        let store = WorkspaceExplorerStore()
        let fake = FakeFileOperator(root: root)
        let editor = WorkspaceEditorStore()
        store.fileOperator = fake
        store.editorStore = editor
        store.setWorkspace(root.path, profile: .workingFolder)
        return (store, fake, editor)
    }

    func testWorkingFolderOperationsGoToTheWorkingFolderAndUndoWithTheCheckpointPath() async throws {
        let (store, fake, editor) = makeFolderStore()
        await waitUntil { !store.rows.isEmpty }
        store.beginNewEntry(folder: false, in: "src")
        await store.commitInlineEdit("new.ts")

        XCTAssertEqual(fake.roots, [.workingFolder])
        XCTAssertEqual(store.selection, "src/new.ts")
        XCTAssertNil(editor.activeTab, "a working folder never opens the code editor")
        let undo = try XCTUnwrap(store.lastUndo)
        XCTAssertEqual(undo.path, root.path + "/src/new.ts")

        await store.undoLastOperation()
        XCTAssertEqual(fake.reverts.first?.1, root.path + "/src/new.ts")
    }

    func testWorkspaceOperationsStayOnTheWorkspaceRoot() async throws {
        let (store, fake, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        await store.delete("README.md")
        XCTAssertEqual(fake.roots, [.workspace])
        XCTAssertEqual(store.lastUndo?.path, "README.md")
    }

    func testWorkingFolderSearchAsksTheWorkingFolder() async {
        let (store, fake, _) = makeFolderStore()
        store.updateFilter("app")
        await waitUntil { !store.searchResults.isEmpty }
        XCTAssertEqual(fake.searchRoots, [.workingFolder])
    }

    func testExpansionDoesNotLeakBetweenWorkspaceAndWorkingFolder() async {
        let (store, _, _) = makeFolderStore()
        await waitUntil { !store.rows.isEmpty }
        store.expand("src")

        let workspace = WorkspaceExplorerStore()
        workspace.setWorkspace(root.path)
        XCTAssertTrue(workspace.expanded.isEmpty, "the same path as a project keeps its own expansion")

        let reopened = WorkspaceExplorerStore()
        reopened.setWorkspace(root.path, profile: .workingFolder)
        XCTAssertEqual(reopened.expanded, ["src"])
    }

    func testChatChangesDecorateRowsAndRollUpToFolders() async {
        let (store, _, _) = makeFolderStore()
        await waitUntil { !store.rows.isEmpty }
        store.applyChanges([
            WorkingFolderChange(path: "src/app.ts", kind: .modified, runId: "r1", undoPath: "/x/src/app.ts"),
            WorkingFolderChange(path: "README.md", kind: .created, runId: "r1", undoPath: "/x/README.md"),
            WorkingFolderChange(path: "gone.txt", kind: .deleted, runId: "r2", undoPath: "/x/gone.txt")
        ])
        XCTAssertEqual(store.decorations["src/app.ts"], .changed)
        XCTAssertEqual(store.decorations["README.md"], .created)
        XCTAssertNil(store.decorations["gone.txt"])
        XCTAssertEqual(store.folderDecorations["src"], .changed)

        store.reload()
        await waitUntil { !store.isLoading }
        XCTAssertEqual(store.decorations["src/app.ts"], .changed, "a reload keeps the chat's marks")
    }

    func testWorkspaceProfileIgnoresChatChanges() async {
        let (store, _, _) = makeStore()
        store.applyChanges([WorkingFolderChange(path: "README.md", kind: .created, runId: "r", undoPath: "/x")])
        XCTAssertNil(store.decorations["README.md"])
    }

    func testRevealChangeWaitsForTheListingThatHoldsThePath() async throws {
        let (store, _, _) = makeFolderStore()
        await waitUntil { !store.rows.isEmpty }
        store.revealChange("src/agent/loop.ts")
        XCTAssertNotEqual(store.selection, "src/agent/loop.ts", "not listed yet")

        try "x".write(to: root.appendingPathComponent("src/agent/loop.ts"), atomically: true, encoding: .utf8)
        store.reload()
        await waitUntil { store.selection == "src/agent/loop.ts" }
        XCTAssertEqual(store.selection, "src/agent/loop.ts")
        XCTAssertTrue(store.highlighted.contains("src/agent/loop.ts"))
        XCTAssertTrue(store.expanded.contains("src/agent"))
    }

    func testMoveIntoOwnSubfolderIsIgnored() async {
        let (store, fake, _) = makeStore()
        await waitUntil { !store.rows.isEmpty }
        await store.move("src", into: "src/agent")
        XCTAssertTrue(fake.operations.isEmpty)
    }
}
