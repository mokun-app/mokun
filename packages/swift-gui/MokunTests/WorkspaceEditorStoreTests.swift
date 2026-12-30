import XCTest
@testable import Mokun

/// Stands in for the runtime. Records what the editor asked for, so a test can
/// assert that a save was even attempted — and writes the file itself, mirroring
/// what `writeWorkspaceFileForUser` does on the other side.
private final class FakeFileWriter: WorkspaceFileWriting, @unchecked Sendable {
    let workspaceRoot: String
    private(set) var requests: [(path: String, content: String, force: Bool)] = []
    private(set) var expectedContents: [String?] = []
    private(set) var folders: [String] = []
    /// Set to force a conflict response regardless of mtimes.
    var forcedConflict = false

    init(workspaceRoot: String) {
        self.workspaceRoot = workspaceRoot
    }

    func writeWorkspaceFile(
        path: String,
        in folder: String,
        content: String,
        expectedModifiedAtMs: Double?,
        expectedContent: String?,
        force: Bool
    ) async throws -> MokunAPIService.WorkspaceFileWriteResult {
        requests.append((path, content, force))
        folders.append(folder)
        expectedContents.append(expectedContent)
        let abs = (workspaceRoot as NSString).appendingPathComponent(path)
        if !force, let expectedContent,
           (try? String(contentsOfFile: abs, encoding: .utf8)) != expectedContent {
            return .init(success: false, conflict: true, error: "conflict", modifiedAtMs: nil)
        }

        if !force, forcedConflict || {
            guard let expectedModifiedAtMs,
                  let current = (try? FileManager.default.attributesOfItem(atPath: abs))?[
                    .modificationDate] as? Date else { return false }
            return current.timeIntervalSince1970 * 1000 - expectedModifiedAtMs > 1_000
        }() {
            return .init(success: false, conflict: true, error: "conflict", modifiedAtMs: nil)
        }

        try content.write(toFile: abs, atomically: true, encoding: .utf8)
        let mtime = (try? FileManager.default.attributesOfItem(atPath: abs))?[.modificationDate] as? Date
        return .init(
            success: true,
            conflict: false,
            error: nil,
            modifiedAtMs: mtime.map { $0.timeIntervalSince1970 * 1000 }
        )
    }
}

@MainActor
final class WorkspaceEditorStoreTests: XCTestCase {
    private var projectA: URL!
    private var projectB: URL!

    override func setUp() async throws {
        try await super.setUp()
        let base = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-editor-tests-\(UUID().uuidString)", isDirectory: true)
        projectA = base.appendingPathComponent("project-a", isDirectory: true)
        projectB = base.appendingPathComponent("project-b", isDirectory: true)
        for root in [projectA!, projectB!] {
            try FileManager.default.createDirectory(
                at: root.appendingPathComponent("src", isDirectory: true),
                withIntermediateDirectories: true
            )
        }
        try "content of A\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)
        try "content of B\n".write(to: file(in: projectB), atomically: true, encoding: .utf8)
    }

    /// The project home opens the project's file while the chat behind it works in its own copy.
    func testAFileOfTheChatsOtherFolderStaysUntilTheFoldersChange() {
        let store = WorkspaceEditorStore()
        let roots = [projectB.path, projectA.path]
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/main.swift")
        store.serve(roots)
        XCTAssertEqual(store.activeWorkspaceRoot, projectA.path)

        store.serve([projectB.path, projectB.path])
        XCTAssertEqual(store.activeWorkspaceRoot, projectB.path)
        XCTAssertTrue(store.visibleTabs.isEmpty)
    }

    func testASaveNamesTheFolderTheFileWasOpenedFrom() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectB.path)
        store.fileWriter = writer
        let name = file(in: projectB).path.dropFirst(projectB.path.count + 1)
        store.openFile(workspaceRoot: projectB.path, relativePath: String(name))
        for _ in 0..<200 where store.activeTab?.isLoading != false { try await Task.sleep(for: .milliseconds(10)) }
        try await store.saveActiveFile(force: true)
        XCTAssertEqual(writer.folders, [projectB.path])
    }

    override func tearDown() async throws {
        if let projectA {
            try? FileManager.default.removeItem(at: projectA.deletingLastPathComponent())
        }
        try await super.tearDown()
    }

    private let relativePath = "src/shared.txt"
    private func file(in root: URL) -> URL {
        root.appendingPathComponent(relativePath)
    }

    // MARK: - The cross-project overwrite this item exists for

    func testSwitchingWorkspaceKeepsEditsHiddenSoTheyCannotBeSavedIntoTheNewProject() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectB.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let idA = try XCTUnwrap(store.activeTabId)
        store.updateContent(for: idA, content: "EDITED IN A")

        store.setActiveWorkspace(projectB.path)

        XCTAssertNil(store.activeTab, "a tab from project A must not be active in project B")
        XCTAssertTrue(store.visibleTabs.isEmpty)
        XCTAssertTrue(store.hasUnsavedWork, "the edits survive the switch")

        try await store.saveActiveFile()
        XCTAssertTrue(writer.requests.isEmpty, "no write may even be attempted")
        XCTAssertEqual(
            try String(contentsOf: file(in: projectB), encoding: .utf8),
            "content of B\n",
            "project B's file must be untouched by project A's buffer"
        )

        store.setActiveWorkspace(projectA.path)
        XCTAssertEqual(store.activeTab?.content, "EDITED IN A", "returning restores the buffer")
    }

    func testSameRelativePathInTwoWorkspacesAreDistinctTabs() async throws {
        let store = WorkspaceEditorStore()
        store.fileWriter = FakeFileWriter(workspaceRoot: projectA.path)
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let idA = try XCTUnwrap(store.activeTabId)

        store.openFile(workspaceRoot: projectB.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let idB = try XCTUnwrap(store.activeTabId)

        XCTAssertNotEqual(idA, idB, "tab identity must include the workspace")
        XCTAssertEqual(store.activeTab?.content, "content of B\n")
    }

    func testSaveWritesIntoTheTabsOwnWorkspace() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "EDITED IN A")

        try await store.saveActiveFile()
        XCTAssertEqual(writer.requests.map(\.path), [relativePath])

        XCTAssertEqual(try String(contentsOf: file(in: projectA), encoding: .utf8), "EDITED IN A")
        XCTAssertEqual(try String(contentsOf: file(in: projectB), encoding: .utf8), "content of B\n")
        XCTAssertFalse(store.activeTab?.isDirty ?? true)
    }

    /// The whole point of routing saves through the runtime: a local fallback
    /// would bypass `checkpointManager.recordBeforeWrite` and make the edit
    /// invisible to /rewind. Without a writer, saving must fail — not write.
    func testSaveWithoutARuntimeWriterFailsInsteadOfWritingLocally() async throws {
        let store = WorkspaceEditorStore()
        store.fileWriter = nil
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "LOCAL WRITE")

        do {
            try await store.saveActiveFile()
            XCTFail("saving without a runtime writer must not silently succeed")
        } catch {
            // expected
        }
        XCTAssertEqual(
            try String(contentsOf: file(in: projectA), encoding: .utf8),
            "content of A\n",
            "no local write may happen behind the runtime's back"
        )
    }

    // MARK: - Concurrent write by the agent

    func testSaveSurfacesTheRuntimesConflictVerdict() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "MINE")

        // The agent writes the same file while the tab is open.
        try await Task.sleep(for: .seconds(1.1)) // filesystem mtime granularity
        try "AGENT WROTE THIS\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)

        do {
            try await store.saveActiveFile()
            XCTFail("expected a conflict")
        } catch {
            XCTAssertTrue(error is WorkspaceEditorConflict)
        }
        XCTAssertEqual(
            try String(contentsOf: file(in: projectA), encoding: .utf8),
            "AGENT WROTE THIS\n",
            "the agent's write must still be on disk after a refused save"
        )

        // The user chose "overwrite anyway".
        try await store.saveActiveFile(force: true)
        XCTAssertEqual(try String(contentsOf: file(in: projectA), encoding: .utf8), "MINE")
        XCTAssertEqual(writer.requests.map(\.force), [false, true])
    }

    func testAWriteWithinTheMtimeToleranceIsStillAConflict() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "MINE")

        try "AGENT, MOMENTS LATER\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)

        do {
            try await store.saveActiveFile()
            XCTFail("expected a conflict")
        } catch {
            XCTAssertTrue(error is WorkspaceEditorConflict)
        }
        XCTAssertEqual(writer.expectedContents, ["content of A\n"])
    }

    func testSecondSaveAfterAFirstOneIsNotAFalseConflict() async throws {
        let store = WorkspaceEditorStore()
        store.fileWriter = FakeFileWriter(workspaceRoot: projectA.path)
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let id = try XCTUnwrap(store.activeTabId)

        store.updateContent(for: id, content: "first")
        try await store.saveActiveFile()
        try await Task.sleep(for: .seconds(1.1))
        store.updateContent(for: id, content: "second")
        // Our own write must refresh the baseline, not look like someone else's.
        try await store.saveActiveFile()
        XCTAssertEqual(try String(contentsOf: file(in: projectA), encoding: .utf8), "second")
    }

    // MARK: - Path containment

    func testSymlinkPointingOutOfTheWorkspaceIsRefused() throws {
        let link = projectA.appendingPathComponent("outside-link")
        try FileManager.default.createSymbolicLink(at: link, withDestinationURL: projectB)
        XCTAssertNil(WorkspaceFileTreeBuilder.absolutePath(workspaceRoot: projectA.path, relativePath: "outside-link/src/shared.txt"))
        XCTAssertNil(WorkspaceFileTreeBuilder.absolutePath(workspaceRoot: projectA.path, relativePath: "outside-link"))
        XCTAssertNotNil(WorkspaceFileTreeBuilder.absolutePath(workspaceRoot: projectA.path, relativePath: "src/shared.txt"))
    }

    func testPathEscapingTheWorkspaceIsRefused() {
        XCTAssertNil(
            WorkspaceFileTreeBuilder.absolutePath(
                workspaceRoot: projectA.path,
                relativePath: "../project-b/src/shared.txt"
            )
        )
        XCTAssertNil(
            WorkspaceFileTreeBuilder.absolutePath(
                workspaceRoot: projectA.path,
                relativePath: "../../../../etc/hosts"
            )
        )
        XCTAssertNotNil(
            WorkspaceFileTreeBuilder.absolutePath(
                workspaceRoot: projectA.path,
                relativePath: "src/../src/shared.txt"
            ),
            "a path that stays inside after normalisation is fine"
        )
    }

    func testOpenFileIgnoresAnEscapingPath() {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: "../project-b/src/shared.txt")
        XCTAssertTrue(store.visibleTabs.isEmpty)
        XCTAssertFalse(store.isPanelVisible)
    }

    // MARK: - Tabs

    private func writeFile(_ name: String, _ content: String, in root: URL) throws {
        try content.write(to: root.appendingPathComponent(name), atomically: true, encoding: .utf8)
    }

    func testPreviewOpenReusesTheUnpinnedTab() async throws {
        try writeFile("src/one.txt", "1", in: projectA)
        try writeFile("src/two.txt", "2", in: projectA)
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/one.txt", pinned: false)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/two.txt", pinned: false)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        XCTAssertEqual(store.visibleTabs.map(\.relativePath), ["src/two.txt"], "browsing replaces the preview tab")

        store.pinTab(try XCTUnwrap(store.activeTabId))
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/one.txt", pinned: false)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        XCTAssertEqual(store.visibleTabs.map(\.relativePath), ["src/two.txt", "src/one.txt"])
    }

    func testEditingPinsAPreviewTab() async throws {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath, pinned: false)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let id = try XCTUnwrap(store.activeTabId)
        XCTAssertFalse(store.activeTab?.isPinned ?? true)
        store.updateContent(for: id, content: "typed")
        XCTAssertTrue(store.activeTab?.isPinned ?? false)
    }

    func testBulkCloseNeverDropsUnsavedBuffers() async throws {
        try writeFile("src/other.txt", "o", in: projectA)
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "dirty")
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/other.txt")
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }

        let kept = store.closeAllTabs()
        XCTAssertEqual(kept, 1)
        XCTAssertEqual(store.visibleTabs.map(\.relativePath), [relativePath])
    }

    func testTabsFollowAnExplorerMove() async throws {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.didMovePath(from: "src", to: "lib", workspaceRoot: projectA.path)
        XCTAssertEqual(store.activeTab?.relativePath, "lib/shared.txt")
        XCTAssertEqual(store.activeTab?.fileName, "shared.txt")
    }

    func testCleanTabReloadsWhenTheAgentWritesAndDirtyTabIsFlagged() async throws {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }

        let later = Date().addingTimeInterval(5)
        try "agent version\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes([.modificationDate: later], ofItemAtPath: file(in: projectA).path)
        store.refreshFromDisk()
        await waitUntil("disk content shown") { store.activeTab?.content == "agent version\n" }
        XCTAssertEqual(store.activeTab?.content, "agent version\n", "a clean tab follows the disk silently")

        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "mine")
        try "agent again\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)
        try FileManager.default.setAttributes(
            [.modificationDate: later.addingTimeInterval(5)],
            ofItemAtPath: file(in: projectA).path
        )
        store.refreshFromDisk()
        XCTAssertEqual(store.activeTab?.diskState, .changedOnDisk)
        XCTAssertEqual(store.activeTab?.content, "mine", "a dirty buffer is never replaced")
    }

    func testCRLFFilesKeepTheirLineEndingsOnSave() async throws {
        try "a\r\nb\r\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        XCTAssertEqual(store.activeTab?.content, "a\nb\n", "the buffer is LF-only")
        XCTAssertEqual(store.activeTab?.lineEnding, .crlf)

        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "a\nb\nc\n")
        try await store.saveActiveFile()
        XCTAssertEqual(writer.requests.last?.content, "a\r\nb\r\nc\r\n")
    }

    // MARK: - Explorer listing
    // Fuzzy search moved to the runtime (`searchWorkspaceFiles`, covered by
    // workspace-file-search.test.ts) so every client ranks the same way.

    func testListingHidesGitInternalsAndFinderLitter() throws {
        try FileManager.default.createDirectory(
            at: projectA.appendingPathComponent(".git/objects", isDirectory: true),
            withIntermediateDirectories: true
        )
        try "x".write(to: projectA.appendingPathComponent(".DS_Store"), atomically: true, encoding: .utf8)
        try "KEY=1".write(to: projectA.appendingPathComponent(".env"), atomically: true, encoding: .utf8)

        let names = try XCTUnwrap(
            WorkspaceFileTreeBuilder.listImmediateChildren(workspaceRoot: projectA.path, relativePath: "")
        ).map(\.name)
        XCTAssertFalse(names.contains(".git"))
        XCTAssertFalse(names.contains(".DS_Store"))
        XCTAssertTrue(names.contains(".env"), "dotfiles stay visible — only git internals and Finder litter hide")
        XCTAssertEqual(names.first, "src", "folders sort first")
    }

    func testSwitchingWorkspaceForgetsCleanTabs() async throws {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        store.setActiveWorkspace(projectB.path)
        XCTAssertTrue(store.tabs.isEmpty)
        XCTAssertFalse(store.hasUnsavedWork)
    }

    func testQuitIsHeldUntilTheUserAgreesToLoseUnsavedBuffers() async throws {
        let store = WorkspaceEditorStore()
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        XCTAssertEqual(store.quitReply(confirmDiscard: { _ in XCTFail("nothing unsaved"); return false }), .terminateNow)

        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "edited")
        store.setActiveWorkspace(projectB.path)
        var asked: [String] = []
        XCTAssertEqual(store.quitReply(confirmDiscard: { asked = $0; return false }), .terminateCancel)
        XCTAssertEqual(asked, ["shared.txt"], "buffers of other projects count too")
        XCTAssertEqual(store.quitReply(confirmDiscard: { _ in true }), .terminateNow)
    }

    func testSavingATabByIdIgnoresWhichTabIsActive() async throws {
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        try "second\n".write(
            to: projectA.appendingPathComponent("src/other.txt"), atomically: true, encoding: .utf8
        )
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        let firstId = try XCTUnwrap(store.activeTabId)
        store.updateContent(for: firstId, content: "first edited")
        store.openFile(workspaceRoot: projectA.path, relativePath: "src/other.txt")
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }

        try await store.saveFile(tabId: firstId)

        XCTAssertEqual(writer.requests.last?.path, relativePath)
        XCTAssertEqual(writer.requests.last?.content, "first edited")
    }

    func testMixedLineEndingsAreWrittenBackUnchanged() async throws {
        try "a\r\nb\nc\r\n".write(to: file(in: projectA), atomically: true, encoding: .utf8)
        let store = WorkspaceEditorStore()
        let writer = FakeFileWriter(workspaceRoot: projectA.path)
        store.fileWriter = writer
        store.openFile(workspaceRoot: projectA.path, relativePath: relativePath)
        await waitUntil("tab loaded") { store.activeTab?.isLoading == false }
        XCTAssertEqual(store.activeTab?.lineEnding, .mixed)
        XCTAssertFalse(store.activeTab?.isDirty ?? true)

        store.updateContent(for: try XCTUnwrap(store.activeTabId), content: "a\r\nb\nc\r\nd")
        try await store.saveActiveFile()
        XCTAssertEqual(writer.requests.last?.content, "a\r\nb\nc\r\nd")
    }
}
