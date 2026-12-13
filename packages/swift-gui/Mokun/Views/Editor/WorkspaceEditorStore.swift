import Foundation
import AppKit
import SwiftUI

/// The editor never writes files itself — it asks the runtime, which owns the
/// sandbox check and the `/rewind` checkpoint. Injected so tests can drive the
/// store without a live runtime.
@MainActor
protocol WorkspaceFileWriting {
    func writeWorkspaceFile(
        path: String,
        content: String,
        expectedModifiedAtMs: Double?,
        expectedContent: String?,
        force: Bool
    ) async throws -> MokunAPIService.WorkspaceFileWriteResult
}

extension MokunAPIService: WorkspaceFileWriting {}

@MainActor
@Observable
final class WorkspaceEditorStore {
    /// Files above this size open as a placeholder, not in the text view.
    nonisolated static let maxEditableBytes = 4 * 1024 * 1024
    private static let recentLimit = 30

    private(set) var tabs: [WorkspaceEditorTab] = []
    var activeTabId: String?
    var isPanelVisible = false
    /// Bumps whenever a file is asked to open, even one already open: the shell
    /// gives the editor the companion slot over a Canvas opened earlier.
    private(set) var openRevision = 0

    /// Workspace the panel is currently showing. Tabs from other workspaces stay
    /// out of `visibleTabs` and can never be the `activeTab`, so a project switch
    /// cannot leave a stale buffer pointing at the new project's files.
    private(set) var activeWorkspaceRoot: String?

    /// Runtime-backed writer. Set once at app startup; nil means "not connected",
    /// and saving is refused rather than falling back to a local write that would
    /// bypass the checkpoint plane.
    var fileWriter: WorkspaceFileWriting?

    /// Most recently opened paths of the active workspace (quick-open default list).
    private(set) var recentPaths: [String] = []

    /// One-shot request for the code view: move the caret to a 1-based line.
    private(set) var pendingLineReveal: (tabId: String, line: Int)?
    /// Bumps with every line request so the view can observe repeats.
    private(set) var lineRevealSerial = 0

    var visibleTabs: [WorkspaceEditorTab] {
        guard let activeWorkspaceRoot else { return [] }
        return tabs.filter { $0.workspaceRoot == activeWorkspaceRoot }
    }

    var activeTab: WorkspaceEditorTab? {
        guard let activeTabId, let activeWorkspaceRoot else { return nil }
        return tabs.first { $0.id == activeTabId && $0.workspaceRoot == activeWorkspaceRoot }
    }

    func tab(id: String) -> WorkspaceEditorTab? {
        tabs.first { $0.id == id }
    }

    /// Whether any buffer, in any workspace, holds edits that are not on disk.
    var hasUnsavedWork: Bool { tabs.contains { $0.isDirty } }

    /// File names of the dirty buffers, for the quit confirmation.
    var unsavedFileNames: [String] { tabs.filter(\.isDirty).map(\.fileName) }

    /// Called when the runtime reports a different workspace. Clean buffers of
    /// other workspaces are forgotten; dirty ones stay, hidden, so a project
    /// switch never drops edits. They cannot be saved while hidden (`activeTab`
    /// only resolves inside the active workspace), so they cannot land in the
    /// wrong project, and they come back when the user returns.
    func setActiveWorkspace(_ root: String?) {
        guard activeWorkspaceRoot != root else { return }
        activeWorkspaceRoot = root
        tabs.removeAll { $0.workspaceRoot != root && !$0.isDirty }
        recentPaths = []
        pendingLineReveal = nil
        if activeTab == nil { activeTabId = visibleTabs.last?.id }
        if visibleTabs.isEmpty { isPanelVisible = false }
    }

    // MARK: - Opening

    /// Opens (or focuses) a file. `pinned: false` is the explorer's single-click
    /// preview: it reuses the current unpinned, unmodified tab instead of
    /// piling up tabs while browsing.
    func openFile(workspaceRoot: String, relativePath: String, pinned: Bool = true, line: Int? = nil) {
        guard !relativePath.isEmpty, !workspaceRoot.isEmpty else { return }
        // A path that escapes the workspace is never openable, whatever produced it.
        guard WorkspaceFileTreeBuilder.absolutePath(
            workspaceRoot: workspaceRoot,
            relativePath: relativePath
        ) != nil else { return }
        openRevision += 1

        if activeWorkspaceRoot != workspaceRoot {
            setActiveWorkspace(workspaceRoot)
        }
        noteRecent(relativePath)

        if let index = tabs.firstIndex(where: {
            $0.workspaceRoot == workspaceRoot && $0.relativePath == relativePath
        }) {
            if pinned { tabs[index].isPinned = true }
            activeTabId = tabs[index].id
            isPanelVisible = true
            if let line { requestLineReveal(tabs[index].id, line: line) }
            return
        }

        let tab = WorkspaceEditorTab.loading(
            workspaceRoot: workspaceRoot,
            relativePath: relativePath,
            pinned: pinned
        )
        if !pinned, let previewIndex = tabs.firstIndex(where: {
            $0.workspaceRoot == workspaceRoot && !$0.isPinned && !$0.isDirty
        }) {
            tabs[previewIndex] = tab
        } else if let activeIndex = tabs.firstIndex(where: { $0.id == activeTabId }) {
            tabs.insert(tab, at: activeIndex + 1)
        } else {
            tabs.append(tab)
        }
        activeTabId = tab.id
        isPanelVisible = true
        if let line { requestLineReveal(tab.id, line: line) }

        Task { await loadFile(tabId: tab.id, preserveSelection: false) }
    }

    func pinTab(_ id: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        tabs[index].isPinned = true
    }

    func requestLineReveal(_ tabId: String, line: Int) {
        pendingLineReveal = (tabId, line)
        lineRevealSerial &+= 1
    }

    func consumeLineReveal(for tabId: String) -> Int? {
        guard let pending = pendingLineReveal, pending.tabId == tabId else { return nil }
        pendingLineReveal = nil
        return pending.line
    }

    // MARK: - Closing

    func closeTab(_ id: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        tabs.remove(at: index)
        if activeTabId == id {
            // Like every editor: focus the neighbour, not the oldest tab.
            let visible = visibleTabs
            let neighbour = visible.indices.contains(index) ? visible[index] : visible.last
            activeTabId = neighbour?.id
        }
        if visibleTabs.isEmpty {
            isPanelVisible = false
        }
    }

    /// Closes clean tabs matching `predicate`; unsaved buffers are never
    /// dropped by a bulk close. Returns how many dirty tabs were kept.
    @discardableResult
    func closeTabs(where predicate: (WorkspaceEditorTab) -> Bool) -> Int {
        let targets = visibleTabs.filter(predicate)
        var kept = 0
        for tab in targets {
            if tab.isDirty {
                kept += 1
            } else {
                closeTab(tab.id)
            }
        }
        return kept
    }

    @discardableResult
    func closeOtherTabs(than id: String) -> Int {
        let kept = closeTabs { $0.id != id }
        if tabs.contains(where: { $0.id == id }) { activeTabId = id }
        return kept
    }

    @discardableResult
    func closeTabsToTheRight(of id: String) -> Int {
        let visible = visibleTabs
        guard let index = visible.firstIndex(where: { $0.id == id }) else { return 0 }
        let right = Set(visible[(index + 1)...].map(\.id))
        return closeTabs { right.contains($0.id) }
    }

    @discardableResult
    func closeSavedTabs() -> Int {
        closeTabs { !$0.isDirty }
    }

    @discardableResult
    func closeAllTabs() -> Int {
        closeTabs { _ in true }
    }

    func selectTab(_ id: String) {
        guard tabs.contains(where: { $0.id == id }) else { return }
        activeTabId = id
        isPanelVisible = true
    }

    /// Ctrl-Tab style cycling through the visible tabs.
    func selectAdjacentTab(offset: Int) {
        let visible = visibleTabs
        guard !visible.isEmpty else { return }
        let current = visible.firstIndex { $0.id == activeTabId } ?? 0
        let next = (current + offset % visible.count + visible.count) % visible.count
        activeTabId = visible[next].id
    }

    func closePanelIfEmpty() {
        if visibleTabs.isEmpty { isPanelVisible = false }
    }

    // MARK: - Editing

    func updateContent(for id: String, content: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        guard tabs[index].content != content else { return }
        tabs[index].content = content
        // Typing into a preview tab keeps it.
        tabs[index].isPinned = true
    }

    func updateSelection(for id: String, selection: NSRange) {
        guard let index = tabs.firstIndex(where: { $0.id == id }),
              tabs[index].selection != selection else { return }
        tabs[index].selection = selection
    }

    func setViewMode(_ mode: WorkspaceEditorViewMode, for id: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }),
              tabs[index].availableViewModes.contains(mode) else { return }
        tabs[index].viewMode = mode
    }

    // MARK: - Saving

    /// Saves the active tab through the runtime.
    ///
    /// The runtime performs the sandbox check, the concurrent-write check and
    /// `checkpointManager.recordBeforeWrite` — that last one is why this does NOT
    /// write the file locally: a direct write is invisible to `/rewind` and gets
    /// silently overwritten by one.
    ///
    /// `force` is the user's explicit "overwrite anyway" after a conflict prompt.
    func saveActiveFile(force: Bool = false) async throws {
        guard let id = activeTab?.id else { return }
        try await saveFile(tabId: id, force: force)
    }

    /// Saves one visible tab; the conflict prompt answers for the tab that conflicted.
    func saveFile(tabId: String, force: Bool = false) async throws {
        guard let tab = visibleTabs.first(where: { $0.id == tabId }),
              tab.kind == .text, !tab.isLoading else { return }
        guard let writer = fileWriter else {
            throw APIError.serverError(String(localized: "Not connected to the Mokun runtime."))
        }

        let diskContent = tab.lineEnding.encode(tab.content)
        let result = try await writer.writeWorkspaceFile(
            path: tab.relativePath,
            content: diskContent,
            expectedModifiedAtMs: tab.loadedModificationDate.map { $0.timeIntervalSince1970 * 1000 },
            expectedContent: tab.expectedDiskContent,
            force: force || tab.diskState == .deletedOnDisk
        )

        if result.conflict {
            throw WorkspaceEditorConflict(fileName: tab.fileName)
        }
        guard result.success else {
            throw APIError.serverError(result.error ?? String(localized: "Could not save \(tab.fileName)"))
        }

        // Re-resolve: the tab list may have changed while the write was in flight.
        guard let index = tabs.firstIndex(where: { $0.id == tab.id }) else { return }
        tabs[index].savedContent = tab.content
        tabs[index].expectedDiskContent = diskContent
        tabs[index].diskState = .inSync
        tabs[index].isPinned = true
        tabs[index].loadedModificationDate = result.modifiedAtMs
            .map { Date(timeIntervalSince1970: $0 / 1000) }
            ?? tab.absolutePath.flatMap { modificationDate(atPath: $0) }
    }

    /// Replaces the buffer with the file on disk — the caller has already asked
    /// the user when the buffer holds edits.
    func reloadFile(_ id: String) {
        Task { await loadFile(tabId: id, preserveSelection: true, discardingEdits: true) }
    }

    /// The user chose "keep mine" for a file changed on disk: the next save
    /// overwrites it deliberately instead of reporting a conflict.
    func keepLocalVersion(of id: String) {
        guard let index = tabs.firstIndex(where: { $0.id == id }) else { return }
        tabs[index].diskState = .inSync
        tabs[index].expectedDiskContent = nil
        tabs[index].loadedModificationDate = tabs[index].absolutePath.flatMap { modificationDate(atPath: $0) }
    }

    // MARK: - Disk changes

    /// Reconciles open tabs with disk after the runtime's change revision moved:
    /// clean tabs reload silently, dirty ones are flagged, vanished files are
    /// kept as unsaved buffers.
    func refreshFromDisk() {
        for tab in visibleTabs where !tab.isLoading {
            guard let index = tabs.firstIndex(where: { $0.id == tab.id }),
                  let path = tab.absolutePath else { continue }
            guard FileManager.default.fileExists(atPath: path) else {
                if tab.kind == .text { tabs[index].diskState = .deletedOnDisk }
                continue
            }
            if tab.diskState == .deletedOnDisk { tabs[index].diskState = .changedOnDisk }
            guard let onDisk = modificationDate(atPath: path),
                  let loaded = tab.loadedModificationDate,
                  onDisk.timeIntervalSince(loaded) > 0.5 else { continue }
            if tab.isDirty {
                tabs[index].diskState = .changedOnDisk
            } else {
                Task { await loadFile(tabId: tab.id, preserveSelection: true) }
            }
        }
    }

    /// The explorer renamed or moved `from` → `to`: tabs follow the file.
    func didMovePath(from: String, to: String, workspaceRoot: String) {
        for index in tabs.indices where tabs[index].workspaceRoot == workspaceRoot {
            guard let moved = ExplorerTreeModel.remap(tabs[index].relativePath, from: from, to: to) else { continue }
            let oldId = tabs[index].id
            tabs[index].relativePath = moved
            tabs[index].fileName = (moved as NSString).lastPathComponent
            tabs[index].language = WorkspaceFileTreeBuilder.language(for: moved)
            tabs[index].diskState = .inSync
            if activeTabId == oldId { activeTabId = tabs[index].id }
        }
        recentPaths = recentPaths.map { ExplorerTreeModel.remap($0, from: from, to: to) ?? $0 }
    }

    /// The explorer deleted `path`: clean tabs close, dirty ones stay flagged.
    func didDeletePath(_ path: String, workspaceRoot: String) {
        let affected = tabs.filter {
            $0.workspaceRoot == workspaceRoot && ExplorerTreeModel.isSameOrDescendant($0.relativePath, of: path)
        }
        for tab in affected {
            if tab.isDirty {
                if let index = tabs.firstIndex(where: { $0.id == tab.id }) {
                    tabs[index].diskState = .deletedOnDisk
                }
            } else {
                closeTab(tab.id)
            }
        }
        recentPaths.removeAll { ExplorerTreeModel.isSameOrDescendant($0, of: path) }
    }

    // MARK: - Loading

    private func noteRecent(_ path: String) {
        recentPaths.removeAll { $0 == path }
        recentPaths.insert(path, at: 0)
        if recentPaths.count > Self.recentLimit { recentPaths.removeLast() }
    }

    private func modificationDate(atPath path: String) -> Date? {
        (try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date
    }

    /// What one read of a file found; produced off the main actor.
    private struct DiskRead: Sendable {
        enum Outcome: Sendable {
            case image(missing: Bool)
            case tooLarge
            case binary
            case text(String)
            case failed(String)
        }
        let size: Int?
        let modified: Date?
        let outcome: Outcome
    }

    nonisolated private static func readFromDisk(path: String, relativePath: String) -> DiskRead {
        let attributes = try? FileManager.default.attributesOfItem(atPath: path)
        let size = (attributes?[.size] as? NSNumber)?.intValue
        let modified = attributes?[.modificationDate] as? Date
        func read(_ outcome: DiskRead.Outcome) -> DiskRead { DiskRead(size: size, modified: modified, outcome: outcome) }

        if WorkspaceFileTreeBuilder.isImageFile(relativePath),
           (relativePath as NSString).pathExtension.lowercased() != "svg" {
            return read(.image(missing: !FileManager.default.fileExists(atPath: path)))
        }
        if let size, size > maxEditableBytes { return read(.tooLarge) }
        if !WorkspaceFileTreeBuilder.isLikelyTextFile(at: path) { return read(.binary) }
        do {
            return read(.text(try String(contentsOfFile: path, encoding: .utf8)))
        } catch {
            return read(.failed(error.localizedDescription))
        }
    }

    /// Reads the file off the main actor, then applies it to the tab. A reload
    /// the user did not ask for (`discardingEdits == false`) never overwrites a
    /// buffer that was edited while the read ran.
    private func loadFile(tabId: String, preserveSelection: Bool, discardingEdits: Bool = false) async {
        guard let index = tabs.firstIndex(where: { $0.id == tabId }),
              let path = tabs[index].absolutePath else { return }
        let relativePath = tabs[index].relativePath
        let read = await Task.detached(priority: .userInitiated) {
            Self.readFromDisk(path: path, relativePath: relativePath)
        }.value
        let size = read.size
        let modified = read.modified

        switch read.outcome {
        case .image(let missing):
            finishLoad(tabId: tabId) { tab in
                tab.kind = .image
                tab.viewMode = .preview
                tab.fileSize = size
                tab.loadedModificationDate = modified
                tab.loadError = missing ? String(localized: "File not found.") : nil
            }
        case .tooLarge:
            finishLoad(tabId: tabId) { tab in
                tab.kind = .tooLarge
                tab.fileSize = size
                tab.loadError = String(localized: "This file is \(ByteCountFormatter.string(fromByteCount: Int64(size ?? 0), countStyle: .file)) — too large to edit in Mokun.")
            }
        case .binary:
            finishLoad(tabId: tabId) { tab in
                tab.kind = .binary
                tab.fileSize = size
                tab.loadError = String(localized: "This file is not text. Open it in its default app instead.")
            }
        case .failed(let message):
            finishLoad(tabId: tabId) { tab in tab.loadError = message }
        case .text(let raw):
            let lineEnding = EditorTextCommands.lineEnding(of: raw)
            let text = lineEnding.decode(raw)
            let indentation = EditorTextCommands.detectIndentation(in: text)
            if !discardingEdits, let current = tab(id: tabId), current.isDirty {
                finishLoad(tabId: tabId) { $0.diskState = .changedOnDisk }
                return
            }
            finishLoad(tabId: tabId) { tab in
                tab.kind = .text
                tab.content = text
                tab.savedContent = text
                tab.expectedDiskContent = raw
                tab.language = WorkspaceFileTreeBuilder.language(for: tab.relativePath)
                tab.loadError = nil
                tab.fileSize = size
                tab.loadedModificationDate = modified
                tab.diskState = .inSync
                tab.lineEnding = lineEnding
                tab.indentation = indentation
                if !preserveSelection || NSMaxRange(tab.selection) > (text as NSString).length {
                    tab.selection = NSRange(location: 0, length: 0)
                }
            }
        }
    }

    /// Re-resolves the tab (the list may have shifted across the read) and
    /// applies the loaded state.
    private func finishLoad(tabId: String, _ apply: (inout WorkspaceEditorTab) -> Void) {
        guard let index = tabs.firstIndex(where: { $0.id == tabId }) else { return }
        apply(&tabs[index])
        tabs[index].isLoading = false
    }
}

extension WorkspaceEditorStore {
    /// The answer to "may the app quit?": unsaved buffers, in any workspace, are
    /// never dropped without the user agreeing. `confirmDiscard` shows the
    /// question (the file names) and returns whether to quit anyway.
    func quitReply(confirmDiscard: (([String]) -> Bool)? = nil) -> NSApplication.TerminateReply {
        guard hasUnsavedWork else { return .terminateNow }
        let ask = confirmDiscard ?? Self.askToDiscardOnQuit
        return ask(unsavedFileNames) ? .terminateNow : .terminateCancel
    }

    private static let namedFilesLimit = 5

    private static func askToDiscardOnQuit(_ fileNames: [String]) -> Bool {
        let alert = NSAlert()
        alert.alertStyle = .warning
        alert.messageText = String(localized: "Quit with unsaved changes?")
        let shown = fileNames.prefix(namedFilesLimit).joined(separator: ", ")
        let more = fileNames.count > namedFilesLimit ? " +\(fileNames.count - namedFilesLimit)" : ""
        alert.informativeText = String(localized: "These files have edits that are not saved: \(shown)\(more). Quitting throws them away.")
        alert.addButton(withTitle: String(localized: "Cancel"))
        alert.addButton(withTitle: String(localized: "Quit without saving"))
        alert.buttons.last?.hasDestructiveAction = true
        return alert.runModal() == .alertSecondButtonReturn
    }
}
