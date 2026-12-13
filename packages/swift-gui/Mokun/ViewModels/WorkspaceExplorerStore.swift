import Foundation
import SwiftUI

/// The last explorer mutation, offered as a one-click Undo.
struct ExplorerUndo: Equatable, Identifiable {
    /// What undoing does to the files, for the open editor tabs.
    enum EditorEffect: Equatable {
        case moved(from: String, to: String)
        case removed(path: String)
    }

    let id = UUID()
    let runId: String
    let path: String
    let summary: String
    var editorEffect: EditorEffect?
}

/// State of the inspector's file explorer: lazily listed directories, the
/// expansion set (persisted per root), selection, row decorations (git, or
/// the chat's own changes in a working folder), inline create/rename, and
/// runtime-backed file operations.
///
/// Listing reads the local disk (the Mac app and runtime share it); every
/// mutation goes through `fileOperator` — the runtime — so it is sandboxed
/// and checkpointed (undoable) like an agent write.
@MainActor
@Observable
final class WorkspaceExplorerStore {
    private static let maxPersistedExpanded = 300

    private(set) var workspaceRoot: String?
    private(set) var profile: ExplorerProfile = .workspace
    private(set) var children: [String: [WorkspaceFileNode]] = [:]
    private(set) var expanded: Set<String> = []
    private(set) var rows: [ExplorerRow] = []
    var selection: String?
    private(set) var decorations: [String: ExplorerDecoration] = [:]
    private(set) var folderDecorations: [String: ExplorerDecoration] = [:]
    /// Rows that just changed: a brief accent wash.
    private(set) var highlighted: Set<String> = []
    private(set) var isLoading = false
    private(set) var rootMissing = false

    var inlineEdit: ExplorerInlineEdit?
    var inlineError: String?
    private(set) var lastUndo: ExplorerUndo?
    private(set) var operationError: String?

    /// Bumped when the view should scroll `selection` into view.
    private(set) var revealSerial = 0

    // Quick filter (runtime fuzzy search).
    private(set) var searchResults: [WorkspaceFileSearchHit] = []
    private(set) var isSearching = false
    private var searchTask: Task<Void, Never>?
    private var reloadTask: Task<Void, Never>?
    private var reloadBurstStart: ContinuousClock.Instant?
    static let reloadMaxWait: Duration = .seconds(1)
    var typeAheadBuffer = ""
    var typeAheadAt = Date.distantPast
    /// A path to reveal once a listing contains it (a file the agent just wrote).
    private var pendingReveal: String?

    weak var fileOperator: WorkspaceFileOperating?
    weak var editorStore: WorkspaceEditorStore?

    /// The editor belongs to the project workspace; a working folder opens in Canvas.
    private var activeEditor: WorkspaceEditorStore? { profile.usesEditor ? editorStore : nil }

    var selectedNode: WorkspaceFileNode? {
        guard let selection else { return nil }
        return rows.first { $0.id == selection }?.node
            ?? searchResults.first { $0.path == selection }.map {
                WorkspaceFileNode(id: $0.path, name: $0.name, relativePath: $0.path, isDirectory: false)
            }
    }

    // MARK: - Workspace

    func setWorkspace(_ root: String?, profile: ExplorerProfile = .workspace) {
        let normalized = root?.isEmpty == false ? root : nil
        guard normalized != workspaceRoot || profile != self.profile else { return }
        workspaceRoot = normalized
        self.profile = profile
        children = [:]
        rows = []
        selection = nil
        inlineEdit = nil
        lastUndo = nil
        searchResults = []
        pendingReveal = nil
        highlighted = []
        decorations = [:]
        folderDecorations = [:]
        expanded = normalized.map { Self.loadExpanded(for: $0, profile: profile) } ?? []
        reload()
    }

    /// Re-lists the root and every expanded folder; expansion and selection survive.
    /// `after` coalesces a burst of change notifications into one listing.
    /// A burst that keeps arriving inside `delay` still lists once per `reloadMaxWait`.
    func reload(after requestedDelay: Duration? = nil) {
        reloadTask?.cancel()
        var delay = requestedDelay
        if delay != nil {
            let now = ContinuousClock.now
            if let start = reloadBurstStart, now - start >= Self.reloadMaxWait {
                delay = nil
            } else if reloadBurstStart == nil {
                reloadBurstStart = now
            }
        }
        if delay == nil { reloadBurstStart = nil }
        guard let root = workspaceRoot else {
            rows = []
            return
        }
        isLoading = children.isEmpty
        let dirs = [""] + expanded.sorted()
        let profile = profile
        reloadTask = Task { [weak self] in
            if let delay {
                try? await Task.sleep(for: delay)
                guard !Task.isCancelled else { return }
                self?.reloadBurstStart = nil
            }
            let listing = Task.detached(priority: .userInitiated) {
                Self.list(root: root, directories: dirs)
            }
            // A detached listing is not a child: cancel it with this reload.
            let listed = await withTaskCancellationHandler { await listing.value } onCancel: { listing.cancel() }
            guard !Task.isCancelled else { return }
            let git = profile.usesGit ? await WorkspaceGitStatusLoader.load(workspaceRoot: root) : [:]
            guard let self, !Task.isCancelled, self.workspaceRoot == root, self.profile == profile else { return }
            self.rootMissing = listed[""] == nil
            // Folders that vanished drop out of the expansion set; one expanded
            // while this listing ran keeps the entries its own listing brought.
            let asked = Set(dirs)
            self.children = listed.merging(self.children.filter { !asked.contains($0.key) }) { listing, _ in listing }
            self.expanded = self.expanded.filter { !asked.contains($0) || listed[$0] != nil }
            if profile.usesGit {
                self.setDecorations(ExplorerDecorations.git(git))
            }
            self.isLoading = false
            self.rebuildRows()
            // One retry per listing: a path that is still absent is gone.
            self.pendingReveal = nil
        }
    }

    /// Listings of the directories that still exist; missing ones are absent.
    nonisolated private static func list(root: String, directories: [String]) -> [String: [WorkspaceFileNode]] {
        var result: [String: [WorkspaceFileNode]] = [:]
        for dir in directories {
            if Task.isCancelled { return result }
            guard let abs = WorkspaceFileTreeBuilder.absolutePath(workspaceRoot: root, relativePath: dir) else {
                continue
            }
            var isDir: ObjCBool = false
            guard FileManager.default.fileExists(atPath: abs, isDirectory: &isDir), isDir.boolValue else {
                continue
            }
            result[dir] = WorkspaceFileTreeBuilder.listImmediateChildren(workspaceRoot: root, relativePath: dir)
        }
        return result
    }

    private func rebuildRows() {
        rows = ExplorerTreeModel.flatten(children: children, expanded: expanded)
        if let selection, !rows.contains(where: { $0.id == selection }),
           searchResults.isEmpty {
            self.selection = nil
        }
        settlePendingReveal()
    }

    private func setDecorations(_ new: [String: ExplorerDecoration]) {
        decorations = new
        folderDecorations = ExplorerDecorations.folderRollUp(new)
    }

    // MARK: - Expansion

    func toggle(_ path: String) {
        if expanded.contains(path) { collapse(path) } else { expand(path) }
    }

    func expand(_ path: String) {
        guard !path.isEmpty, !expanded.contains(path) else { return }
        expanded.insert(path)
        persistExpanded()
        if children[path] != nil {
            rebuildRows()
            return
        }
        guard let root = workspaceRoot else { return }
        Task { [weak self] in
            let listed = await Task.detached(priority: .userInitiated) {
                Self.list(root: root, directories: [path])
            }.value
            guard let self, self.workspaceRoot == root else { return }
            if let entries = listed[path] { self.children[path] = entries }
            self.rebuildRows()
        }
    }

    func collapse(_ path: String) {
        guard expanded.remove(path) != nil else { return }
        persistExpanded()
        rebuildRows()
    }

    func collapseAll() {
        expanded = []
        persistExpanded()
        rebuildRows()
    }

    /// Expands every ancestor of `path`, selects it and scrolls to it.
    func reveal(_ path: String) {
        for folder in ExplorerTreeModel.ancestors(of: path) where !expanded.contains(folder) {
            expand(folder)
        }
        selection = path
        revealSerial &+= 1
    }

    /// Bumped by callers that moved the selection and want it in view.
    func scrollToSelection() { revealSerial &+= 1 }

    /// Reveals `path` and washes its row — as soon as a listing holds it, which
    /// for a file the agent just wrote may be one reload away.
    func revealChange(_ path: String) {
        pendingReveal = path
        settlePendingReveal()
    }

    private func settlePendingReveal() {
        guard let path = pendingReveal else { return }
        for folder in ExplorerTreeModel.ancestors(of: path) where !expanded.contains(folder) {
            expand(folder)
        }
        guard rows.contains(where: { $0.id == path }) else { return }
        pendingReveal = nil
        selection = path
        revealSerial &+= 1
        highlighted.insert(path)
        Task { [weak self] in
            try? await Task.sleep(for: Self.highlightDuration)
            self?.highlighted.remove(path)
        }
    }

    /// How long a new change keeps its wash.
    private static let highlightDuration = Duration.milliseconds(1800)

    /// Marks the files the chat changed in a working folder (the git slot's counterpart).
    func applyChanges(_ changes: [WorkingFolderChange]) {
        guard profile == .workingFolder else { return }
        setDecorations(ExplorerDecorations.chat(changes))
    }

    // MARK: - Git

    func reloadGitStatus() async {
        guard profile.usesGit, let root = workspaceRoot else { return }
        let git = await WorkspaceGitStatusLoader.load(workspaceRoot: root)
        guard workspaceRoot == root else { return }
        setDecorations(ExplorerDecorations.git(git))
    }

    // MARK: - Quick filter

    func updateFilter(_ query: String) {
        searchTask?.cancel()
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, let fileOperator else {
            searchResults = []
            isSearching = false
            return
        }
        isSearching = true
        let root = profile.wireRoot
        searchTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(90))
            guard !Task.isCancelled else { return }
            let hits = (try? await fileOperator.searchWorkspaceFiles(query: trimmed, limit: 200, root: root)) ?? []
            guard !Task.isCancelled, let self else { return }
            self.searchResults = hits
            self.isSearching = false
        }
    }

    // MARK: - Inline create / rename

    /// Folder a "New File/Folder" goes into: the selected folder, or the
    /// selected file's folder, or the root.
    func targetFolderForNewEntry(_ explicit: String? = nil) -> String {
        if let explicit { return explicit }
        guard let node = selectedNode else { return "" }
        return node.isDirectory ? node.relativePath : ExplorerTreeModel.parentPath(of: node.relativePath)
    }

    func beginNewEntry(folder: Bool, in parent: String? = nil) {
        let target = targetFolderForNewEntry(parent)
        if !target.isEmpty { expand(target) }
        inlineError = nil
        inlineEdit = folder ? .newFolder(parent: target) : .newFile(parent: target)
    }

    func beginRename(_ path: String) {
        inlineError = nil
        inlineEdit = .rename(path: path)
        selection = path
    }

    func cancelInlineEdit() {
        inlineEdit = nil
        inlineError = nil
    }

    /// Live validation while typing; nil = acceptable.
    func validateInline(_ name: String) -> String? {
        guard let edit = inlineEdit else { return nil }
        let siblings = (children[edit.parent] ?? []).map(\.name)
        switch edit {
        case .rename(let path):
            return ExplorerTreeModel.validateName(name, siblings: siblings, current: ExplorerTreeModel.name(of: path))
        case .newFile, .newFolder:
            return ExplorerTreeModel.validateName(name, siblings: siblings)
        }
    }

    func commitInlineEdit(_ rawName: String) async {
        guard let edit = inlineEdit else { return }
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        if case .rename(let path) = edit, name == ExplorerTreeModel.name(of: path) {
            cancelInlineEdit()
            return
        }
        if let problem = validateInline(name) {
            inlineError = problem
            return
        }
        let target = ExplorerTreeModel.join(edit.parent, name)
        switch edit {
        case .newFile:
            if let result = await perform(.createFile, path: target, summary: String(localized: "Created \(name)"), undoEffect: { .removed(path: $0.path ?? target) }) {
                inlineEdit = nil
                let created = result.path ?? target
                reveal(created)
                if let root = workspaceRoot {
                    activeEditor?.openFile(workspaceRoot: root, relativePath: created, pinned: true)
                }
            }
        case .newFolder:
            if let result = await perform(.createFolder, path: target, summary: String(localized: "Created folder \(name)"), undoEffect: { .removed(path: $0.path ?? target) }) {
                inlineEdit = nil
                let created = result.path ?? target
                expand(created)
                reveal(created)
            }
        case .rename(let path):
            await move(path, to: target, summary: String(localized: "Renamed to \(name)"))
        }
    }

    // MARK: - Operations

    func duplicate(_ path: String) async {
        guard let result = await perform(
            .duplicate, path: path, summary: String(localized: "Duplicated \(ExplorerTreeModel.name(of: path))"),
            undoEffect: { $0.path.map { .removed(path: $0) } }
        ),
              let copy = result.path else { return }
        reveal(copy)
    }

    func delete(_ path: String) async {
        guard await perform(.delete, path: path, summary: String(localized: "Deleted \(ExplorerTreeModel.name(of: path))")) != nil,
              let root = workspaceRoot else { return }
        if let selection, ExplorerTreeModel.isSameOrDescendant(selection, of: path) {
            self.selection = ExplorerTreeModel.parentPath(of: path).nilIfEmpty
        }
        activeEditor?.didDeletePath(path, workspaceRoot: root)
    }

    /// Drag & drop: move `source` into `folder` ("" = root).
    func move(_ source: String, into folder: String) async {
        guard let destination = ExplorerTreeModel.moveDestination(of: source, into: folder) else { return }
        let siblings = (children[folder] ?? []).map(\.name)
        if siblings.contains(ExplorerTreeModel.name(of: source)) {
            let name = ExplorerTreeModel.name(of: source)
            operationError = folder.isEmpty
                ? String(localized: "“\(name)” already exists in the project root.")
                : String(localized: "“\(name)” already exists in \(folder).")
            return
        }
        if !folder.isEmpty { expand(folder) }
        await move(source, to: destination, summary: String(localized: "Moved \(ExplorerTreeModel.name(of: source))"))
    }

    private func move(_ source: String, to destination: String, summary: String) async {
        guard let result = await perform(
            .rename, path: source, newPath: destination, summary: summary,
            undoEffect: { .moved(from: $0.path ?? destination, to: source) }
        ),
              let root = workspaceRoot else { return }
        inlineEdit = nil
        let moved = result.path ?? destination
        expanded = Set(expanded.map { ExplorerTreeModel.remap($0, from: source, to: moved) ?? $0 })
        persistExpanded()
        activeEditor?.didMovePath(from: source, to: moved, workspaceRoot: root)
        reveal(moved)
    }

    func undoLastOperation() async {
        guard let undo = lastUndo, let fileOperator else { return }
        lastUndo = nil
        let root = workspaceRoot
        do {
            _ = try await fileOperator.revertCheckpointFile(runId: undo.runId, path: undo.path)
            guard let root, workspaceRoot == root else { return }
            switch undo.editorEffect {
            case .moved(let from, let to): activeEditor?.didMovePath(from: from, to: to, workspaceRoot: root)
            case .removed(let path): activeEditor?.didDeletePath(path, workspaceRoot: root)
            case nil: break
            }
            activeEditor?.refreshFromDisk()
            reload()
        } catch {
            operationError = String(localized: "Undo failed: \(error.localizedDescription)")
        }
    }

    func dismissUndo() { lastUndo = nil }
    func dismissOperationError() { operationError = nil }

    private func perform(
        _ kind: WorkspaceFileOperationKind,
        path: String,
        newPath: String? = nil,
        summary: String,
        undoEffect: (WorkspaceFileOperationResult) -> ExplorerUndo.EditorEffect? = { _ in nil }
    ) async -> WorkspaceFileOperationResult? {
        let root = workspaceRoot
        let profile = profile
        guard let fileOperator else {
            report(String(localized: "Not connected to the Mokun runtime."), inline: kind != .delete && kind != .duplicate)
            return nil
        }
        do {
            let result = try await fileOperator.workspaceFileOperation(
                kind, path: path, newPath: newPath, content: nil, root: profile.wireRoot
            )
            // The explorer moved on to another workspace while the runtime worked.
            guard workspaceRoot == root, self.profile == profile else { return nil }
            guard result.success else {
                report(result.error ?? String(localized: "The operation failed."), inline: inlineEdit != nil)
                return nil
            }
            operationError = nil
            if let runId = result.runId, let undoPath = profile.undoPath(of: result) {
                lastUndo = ExplorerUndo(
                    runId: runId, path: undoPath, summary: summary, editorEffect: undoEffect(result)
                )
            }
            reload()
            return result
        } catch {
            guard workspaceRoot == root, self.profile == profile else { return nil }
            report(error.localizedDescription, inline: inlineEdit != nil)
            return nil
        }
    }

    private func report(_ message: String, inline: Bool) {
        if inline { inlineError = message } else { operationError = message }
    }

    // MARK: - Persistence

    private static func loadExpanded(for root: String, profile: ExplorerProfile) -> Set<String> {
        Set(UserDefaults.standard.stringArray(forKey: profile.expansionKey(for: root)) ?? [])
    }

    private func persistExpanded() {
        guard let root = workspaceRoot else { return }
        let paths = Array(expanded.sorted().prefix(Self.maxPersistedExpanded))
        UserDefaults.standard.set(paths, forKey: profile.expansionKey(for: root))
    }
}
