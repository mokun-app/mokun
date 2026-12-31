import SwiftUI
import AppKit

/// Inspector Files tab: the workspace explorer, or — in chat mode — the chat's
/// working folder (`ExplorerProfile`). State lives in `WorkspaceExplorerStore`;
/// this view is layout, gestures and keyboard.
struct InspectorFilesPanel: View {
    let workspaceRoot: String?
    var profile: ExplorerProfile = .workspace

    @Environment(MokunAPIService.self) var apiService
    @Environment(\.scenePhase) private var scenePhase
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(WorkspaceExplorerStore.self) var explorer
    @Environment(ChatCanvasStore.self) var canvasStore
    @Environment(DesignTabStore.self) var designStore: DesignTabStore?

    @State private var filter = ""
    @State private var searchScope = ExplorerSearchScope.names
    @State private var textSearch = WorkspaceTextSearchModel()
    @State private var deleteCandidate: WorkspaceFileNode?
    @State private var dropTarget: String?
    @State var folderStatus = WorkingFolderStatusModel()
    @State private var liveTargets = ExplorerLiveTargets.none
    @FocusState private var treeFocused: Bool
    @FocusState private var filterFocused: Bool

    var isFiltering: Bool {
        !filter.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(spacing: 0) {
            if profile == .workingFolder {
                WorkingFolderHeader(
                    root: workspaceRoot,
                    status: folderStatus.status,
                    changedCount: folderStatus.changedCount,
                    index: folderIndex,
                    onRefresh: {
                        explorer.reload()
                        refreshStatus()
                    },
                    onCollapse: { explorer.collapseAll() }
                )
            } else {
                toolbar
                ExplorerBranchRow()
            }
            searchField
            ExplorerSearchScopePicker(scope: $searchScope)
            MokunDivider(strength: .section)
            if let undo = explorer.lastUndo {
                ExplorerUndoNotice(
                    undo: undo,
                    onUndo: { Task { await explorer.undoLastOperation() } },
                    onDismiss: { explorer.dismissUndo() }
                )
            }
            if let error = explorer.operationError {
                ExplorerErrorStrip(message: error) { explorer.dismissOperationError() }
            }
            content
        }
        .task(id: "\(profile)|\(workspaceRoot ?? "")|\(profile == .workingFolder ? apiService.displayedSessionId ?? "" : "")") {
            explorer.setWorkspace(workspaceRoot, profile: profile)
            guard profile == .workingFolder else { return }
            folderStatus.reset()
            folderStatus.reader = apiService
            explorer.applyChanges([])
            await syncFolderStatus()
        }
        .onAppear { if isBound { explorer.reload() } }
        .task(id: "\(scenePhase == .active)|\(profile)") {
            if scenePhase == .active { await explorer.followGit() }
        }
        .background {
            if profile == .workingFolder { ExplorerLiveTargetFeed(root: workspaceRoot, targets: $liveTargets) }
        }
        .onChange(of: apiService.workspace.filesRevision) { _, _ in
            explorer.reload(after: .milliseconds(150))
            if isFiltering { search() }
            refreshStatus()
        }
        .onChange(of: apiService.chromeState?.generating) { was, now in
            if was == true, now != true { refreshStatus() }
        }
        .onReceive(NotificationCenter.default.publisher(for: .mokunRevealChatDeliverable)) { note in
            revealDeliverable(note)
        }
        .onChange(of: filter) { search() }
        .onChange(of: searchScope) {
            search()
            filterFocused = true
        }
        .onChange(of: workspaceRoot) { _, _ in
            filter = ""
        }
        .onChange(of: editorStore.activeTab?.relativePath) { _, path in
            // Follow the active editor like every IDE explorer does.
            guard profile.usesEditor, let path, !isFiltering, explorer.inlineEdit == nil else { return }
            explorer.reveal(path)
        }
        .explorerDeleteConfirmation($deleteCandidate) { node in
            Task { await explorer.delete(node.relativePath) }
        }
    }

    /// The project the tree belongs to: a chat's own copy lies in a folder only the runtime names.
    private var namedRoot: String? { profile == .workingCopy ? apiService.scope?.workspaceRoot : workspaceRoot }

    // MARK: - Chrome

    private var toolbar: some View {
        MokunPaneHeader {
            MokunSymbolImage(name: "folder", pointSize: MokunIconSize.inline, weight: .semibold)
            Text(namedRoot.map { URL(fileURLWithPath: $0).lastPathComponent } ?? String(localized: "No folder"))
                .foregroundStyle(MokunTheme.inkSecondary)
                .help(workspaceRoot ?? String(localized: "No folder"))
        } actions: {
            Group {
                MokunToolbarButton(systemImage: "doc.badge.plus", help: "New file") { explorer.beginNewEntry(folder: false) }
                MokunToolbarButton(systemImage: "folder.badge.plus", help: "New folder") { explorer.beginNewEntry(folder: true) }
                MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh") { explorer.reload() }
                MokunToolbarButton(systemImage: "rectangle.compress.vertical", help: "Collapse folders") { explorer.collapseAll() }
            }
            .disabled(workspaceRoot?.isEmpty != false)
        }
    }

    private var searchField: some View {
        ExplorerSearchField(
            filter: $filter,
            prompt: searchScope == .names ? LocalizedStringKey("Go to file") : LocalizedStringKey("Search in files"),
            isSearching: explorer.isSearching || textSearch.isSearching,
            focus: $filterFocused,
            onSubmit: openFirstSearchResult,
            onDownArrow: {
                guard isFiltering, searchScope == .names, let first = explorer.searchResults.first else { return false }
                explorer.selection = first.path
                treeFocused = true
                return true
            }
        )
    }

    // MARK: - Content

    @ViewBuilder
    private var content: some View {
        if workspaceRoot?.isEmpty != false {
            MokunEmptyState(title: "No project", systemImage: "folder", scale: .panel)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if !isBound {
            loadingState
        } else if isFiltering {
            searchResults
        } else if explorer.isLoading && explorer.rows.isEmpty {
            loadingState
        } else if explorer.rootMissing {
            MokunEmptyState(
                systemImage: "folder.badge.questionmark",
                title: .verbatim(profile == .workingFolder ? String(localized: "Could not read folder") : String(localized: "Could not read project")),
                text: "Check folder permissions and try again."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if profile == .workingFolder, explorer.rows.isEmpty, explorer.inlineEdit == nil {
            MokunEmptyState(
                systemImage: "folder",
                title: "This folder is empty",
                text: "Files Mokun adds here will show up in this tree."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .mokunContextMenu { rootContextMenu }
        } else {
            tree
        }
    }

    private var loadingState: some View {
        InspectorLoadingState(text: profile == .workingFolder ? String(localized: "Reading folder") : String(localized: "Scanning project"))
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private var tree: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if let edit = explorer.inlineEdit, ExplorerTreeModel.insertionIndex(forNewEntryIn: edit.parent, rows: explorer.rows) == -1,
                       !isRename(edit) {
                        inlineEditor(edit, depth: 0)
                    }
                    ForEach(Array(explorer.rows.enumerated()), id: \.element.id) { index, row in
                        rowView(row, index: index)
                    }
                    // Empty space below the tree is the root drop zone.
                    Color.clear
                        .frame(height: 60)
                        .contentShape(Rectangle())
                        .onDrop(of: [.fileURL], isTargeted: dropBinding(for: "")) { providers in
                            handleDrop(providers, into: "")
                        }
                        .mokunDismissScrim { explorer.selection = nil }
                        .mokunContextMenu { rootContextMenu }
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 6)
            }
            .focusable()
            .focusEffectDisabled()
            .focused($treeFocused)
            .onKeyPress(phases: .down, action: handleKey)
            .onChange(of: explorer.revealSerial) { _, _ in
                guard let target = explorer.selection else { return }
                withAnimation(MokunMotion.quick) { proxy.scrollTo(target) }
            }
        }
    }

    @ViewBuilder
    private func rowView(_ row: ExplorerRow, index: Int) -> some View {
        if case .rename(let path) = explorer.inlineEdit, path == row.id {
            inlineEditor(.rename(path: path), depth: row.depth, initialName: row.node.name, isFolder: row.node.isDirectory)
        } else {
            ExplorerTreeRowView(
                row: row,
                isSelected: explorer.selection == row.id,
                isActiveFile: profile.usesEditor && editorStore.activeTab?.relativePath == row.id,
                isDropTarget: dropTarget == row.id && row.node.isDirectory,
                isHighlighted: explorer.highlighted.contains(row.id),
                fileStatus: explorer.decorations[row.id],
                folderStatus: explorer.folderDecorations[row.id],
                live: liveTargets.mark(for: row.id),
                onToggle: { explorer.toggle(row.id) }
            )
            .id(row.id)
            .mokunTapAction(takesFocus: false) { activate(row.node, pinned: false) }
            .simultaneousGesture(TapGesture(count: 2).onEnded {
                if !row.node.isDirectory { activate(row.node, pinned: true) }
            })
            .onDrag { actions.dragProvider(for: row.node) }
            .onDrop(of: [.fileURL], isTargeted: dropBinding(for: ExplorerTreeModel.dropFolder(for: row.node))) { providers in
                handleDrop(providers, into: ExplorerTreeModel.dropFolder(for: row.node))
            }
            .mokunContextMenu { actions.contextMenu(for: row.node) }
            if let edit = explorer.inlineEdit, !isRename(edit),
               ExplorerTreeModel.insertionIndex(forNewEntryIn: edit.parent, rows: explorer.rows) == index {
                inlineEditor(edit, depth: row.depth + 1)
            }
        }
    }

    private func inlineEditor(
        _ edit: ExplorerInlineEdit,
        depth: Int,
        initialName: String = "",
        isFolder: Bool? = nil
    ) -> some View {
        let folder: Bool = {
            if let isFolder { return isFolder }
            if case .newFolder = edit { return true }
            return false
        }()
        return ExplorerInlineEditRow(
            depth: depth,
            isFolder: folder,
            initialName: initialName,
            error: explorer.inlineError,
            validate: { explorer.validateInline($0) },
            onCommit: { name in Task { await explorer.commitInlineEdit(name) } },
            onCancel: {
                explorer.cancelInlineEdit()
                treeFocused = true
            }
        )
        .id("inline-edit-\(edit.parent)")
    }

    @ViewBuilder
    private var searchResults: some View {
        switch searchScope {
        case .names:
            ExplorerSearchResultsList(
                explorer: explorer,
                actions: actions,
                focus: $treeFocused,
                onFocusFilter: { filterFocused = true },
                onClearFilter: { filter = "" }
            )
        case .contents:
            ExplorerTextResults(search: textSearch, onOpen: openMatch)
        }
    }

    private func search() {
        explorer.updateFilter(searchScope == .names ? filter : "")
        textSearch.search(searchScope == .contents ? filter : "", root: profile.wireRoot, in: apiService)
    }

    /// The results stay: one search usually opens several of its lines.
    private func openMatch(_ path: String, line: Int) {
        guard profile.usesEditor, let workspaceRoot else {
            return activate(ExplorerActions.fileNode(path), pinned: true)
        }
        editorStore.openFile(workspaceRoot: workspaceRoot, relativePath: path, lines: line...line)
    }

    // MARK: - Actions

    private var actions: ExplorerActions {
        ExplorerActions(
            workspaceRoot: workspaceRoot,
            explorer: explorer,
            editorStore: editorStore,
            requestDelete: { deleteCandidate = $0 },
            activate: { node, pinned in activate(node, pinned: pinned) },
            profile: profile,
            canMutate: canMutate,
            openInDesign: profile.usesEditor ? openPageInDesign : nil,
            openInCanvas: profile.usesEditor ? openPageInCanvas : nil
        )
    }

    private func activate(_ node: WorkspaceFileNode, pinned: Bool) {
        explorer.selection = node.relativePath
        treeFocused = true
        if node.isDirectory {
            explorer.toggle(node.relativePath)
        } else if profile == .workingFolder {
            // A click previews what Canvas renders; launching another app takes a deliberate open.
            let target = actions.absolutePath(node).map(WorkingFolderOpenTarget.forFile(at:))
            if pinned || target == .canvas {
                actions.openWorkingFolderFile(node, canvas: canvasStore, sessionId: apiService.displayedSessionId)
            }
        } else if let workspaceRoot {
            editorStore.openFile(workspaceRoot: workspaceRoot, relativePath: node.relativePath, pinned: pinned)
        }
    }

    private func openFirstSearchResult() {
        if searchScope == .contents {
            guard let file = textSearch.matches.files.first, let match = file.matches.first else { return }
            return openMatch(file.path, line: match.line)
        }
        guard let hit = explorer.searchResults.first else { return }
        activate(ExplorerActions.fileNode(hit.path), pinned: true)
        filter = ""
    }

    private func isRename(_ edit: ExplorerInlineEdit) -> Bool {
        if case .rename = edit { return true }
        return false
    }

    private func dropBinding(for folder: String) -> Binding<Bool> {
        Binding(
            get: { dropTarget == folder },
            set: { targeted in
                if targeted { dropTarget = folder } else if dropTarget == folder { dropTarget = nil }
            }
        )
    }

    private func handleDrop(_ providers: [NSItemProvider], into folder: String) -> Bool {
        dropTarget = nil
        return actions.handleDrop(providers, into: folder)
    }

    private func handleKey(_ press: KeyPress) -> KeyPress.Result {
        guard explorer.inlineEdit == nil,
              let command = ExplorerKeyCommand.resolve(
                  key: press.key,
                  modifiers: press.modifiers,
                  characters: press.characters
              ) else { return .ignored }
        switch command {
        case .move(let delta): explorer.moveSelection(by: delta)
        case .edge(let last): explorer.selectEdge(last: last)
        case .expandOrDescend: explorer.expandOrDescend()
        case .collapseOrAscend: explorer.collapseOrAscend()
        case .typeAhead(let text): explorer.typeAhead(text)
        case .openPinned, .preview, .delete, .rename:
            guard let node = explorer.selectedNode else { return .ignored }
            switch command {
            case .openPinned: activate(node, pinned: true)
            case .preview:
                guard !node.isDirectory else { return .ignored }
                activate(node, pinned: false)
            case .delete: if canMutate { deleteCandidate = node }
            default: if canMutate { explorer.beginRename(node.relativePath) }
            }
        }
        return .handled
    }
}
