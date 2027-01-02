import AppKit
import SwiftUI
import UniformTypeIdentifiers

/// Row actions shared by the explorer tree and its search results: open,
/// context menu, drag & drop. Mutations go through `WorkspaceExplorerStore`
/// (and so through the runtime); this only adapts gestures to it.
@MainActor
struct ExplorerActions {
    let workspaceRoot: String?
    let explorer: WorkspaceExplorerStore
    let editorStore: WorkspaceEditorStore
    /// Confirmation lives in the panel (alert state).
    let requestDelete: (WorkspaceFileNode) -> Void
    /// Folder toggle / file open; `pinned: false` is the single-click preview.
    let activate: (WorkspaceFileNode, _ pinned: Bool) -> Void
    var profile: ExplorerProfile = .workspace
    /// False in a read-only working folder: no create, rename, move or delete.
    var canMutate = true
    /// Starts a design from this workspace seeded with an HTML page (workspace-relative);
    /// nil where there is no Design tab to open into.
    var openInDesign: ((String) -> Void)? = nil
    /// Pins an HTML page (absolute path) in the Canvas beside the code; nil where the Canvas is not offered.
    var openInCanvas: ((String) -> Void)? = nil

    static func fileNode(_ path: String) -> WorkspaceFileNode {
        WorkspaceFileNode(id: path, name: ExplorerTreeModel.name(of: path), relativePath: path, isDirectory: false)
    }

    func absolutePath(_ node: WorkspaceFileNode) -> String? {
        guard let workspaceRoot else { return nil }
        return WorkspaceFileTreeBuilder.absolutePath(workspaceRoot: workspaceRoot, relativePath: node.relativePath)
    }

    func mentionInChat(_ node: WorkspaceFileNode) {
        Self.mention(ComposerTokenHighlight.fileToken(for: node.relativePath))
    }

    /// Adds `reference` to the draft of the shown chat and puts the caret there.
    static func mention(_ reference: String) {
        NotificationCenter.default.post(
            name: .mokunPrefillChatComposer,
            object: nil,
            userInfo: ["text": "\(reference) ", "append": true]
        )
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    func copy(_ text: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    @ViewBuilder
    func contextMenu(for node: WorkspaceFileNode) -> some View {
        if profile == .workingFolder {
            workingFolderContextMenu(for: node)
        } else {
            workspaceContextMenu(for: node)
        }
    }

    @ViewBuilder
    private func workspaceContextMenu(for node: WorkspaceFileNode) -> some View {
        let folder = node.isDirectory ? node.relativePath : ExplorerTreeModel.parentPath(of: node.relativePath)
        Button("New file…") {
            explorer.selection = node.relativePath
            explorer.beginNewEntry(folder: false, in: folder)
        }
        Button("New folder…") {
            explorer.selection = node.relativePath
            explorer.beginNewEntry(folder: true, in: folder)
        }
        Divider()
        if !node.isDirectory {
            Button("Open") { activate(node, true) }
            Button("Open in Default App") {
                if let path = absolutePath(node) { NSWorkspace.shared.open(URL(fileURLWithPath: path)) }
            }
        }
        Button("Reveal in Finder") {
            if let path = absolutePath(node) {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            }
        }
        if !node.isDirectory, CodeDesignSeed.isSeedable(node.relativePath) {
            if CodeDesignSeed.isPage(node.relativePath), let openInCanvas, let path = absolutePath(node) {
                Button("Open in Canvas") { openInCanvas(path) }
            }
            if let openInDesign {
                Button(MokunAction.designOpen.label) { openInDesign(node.relativePath) }
            }
        }
        Button("Mention in chat") { mentionInChat(node) }
        Divider()
        Button("Copy path") { if let path = absolutePath(node) { copy(path) } }
        Button("Copy relative path") { copy(node.relativePath) }
        Divider()
        Button("Rename…") { explorer.beginRename(node.relativePath) }
        Button("Duplicate") { Task { await explorer.duplicate(node.relativePath) } }
        Button("Delete…", role: .destructive) { requestDelete(node) }
    }

    /// A file URL: the tree moves it on drop, Finder copies it, and the chat
    /// composer attaches it. A working-folder row also carries a
    /// `ComposerFileReference`, which the composer reads first and writes as an `@` reference.
    func dragProvider(for node: WorkspaceFileNode) -> NSItemProvider {
        guard let path = absolutePath(node) else { return NSItemProvider() }
        let provider = NSItemProvider(object: URL(fileURLWithPath: path) as NSURL)
        if profile == .workingFolder, let workspaceRoot {
            ComposerFileReference(path: node.relativePath, root: workspaceRoot, isDirectory: node.isDirectory)
                .register(on: provider)
        }
        return provider
    }

    /// Only files from this workspace move; drops from elsewhere are ignored
    /// (importing is the chat composer's job).
    func handleDrop(_ providers: [NSItemProvider], into folder: String) -> Bool {
        guard canMutate, let workspaceRoot else { return false }
        let rootPath = URL(fileURLWithPath: workspaceRoot).standardizedFileURL.path
        let store = explorer
        var accepted = false
        for provider in providers where provider.canLoadObject(ofClass: URL.self) {
            accepted = true
            _ = provider.loadObject(ofClass: URL.self) { url, _ in
                guard let url else { return }
                let path = url.standardizedFileURL.path
                guard path.hasPrefix(rootPath + "/") else { return }
                let relative = String(path.dropFirst(rootPath.count + 1))
                Task { @MainActor in await store.move(relative, into: folder) }
            }
        }
        return accepted
    }
}

/// Quick-filter results under the explorer's filter field.
struct ExplorerSearchResultsList: View {
    let explorer: WorkspaceExplorerStore
    let actions: ExplorerActions
    let focus: FocusState<Bool>.Binding
    let onFocusFilter: () -> Void
    let onClearFilter: () -> Void

    var body: some View {
        if explorer.searchResults.isEmpty {
            if explorer.isSearching {
                InspectorLoadingState(text: String(localized: "Searching"))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                MokunEmptyState(systemImage: "magnifyingglass", title: "No matches", text: "Try fewer or different characters.")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(spacing: 0) {
                        ForEach(explorer.searchResults) { hit in
                            let node = ExplorerActions.fileNode(hit.path)
                            ExplorerSearchResultRow(
                                hit: hit,
                                isSelected: explorer.selection == hit.path,
                                fileStatus: explorer.decorations[hit.path]
                            )
                            .id(hit.path)
                            .mokunTapAction(takesFocus: false) { actions.activate(node, false) }
                            .simultaneousGesture(TapGesture(count: 2).onEnded { actions.activate(node, true) })
                            .onDrag { actions.dragProvider(for: node) }
                            .mokunContextMenu { actions.contextMenu(for: node) }
                        }
                    }
                    .padding(6)
                }
                .focusable()
                .focusEffectDisabled()
                .focused(focus)
                .onKeyPress(phases: .down) { press in handleKey(press, proxy: proxy) }
            }
        }
    }

    private func handleKey(_ press: KeyPress, proxy: ScrollViewProxy) -> KeyPress.Result {
        let hits = explorer.searchResults
        let current = hits.firstIndex { $0.path == explorer.selection }
        switch press.key {
        case .downArrow, .upArrow:
            if press.key == .upArrow, current == 0 {
                onFocusFilter()
                return .handled
            }
            let delta = press.key == .downArrow ? 1 : -1
            let next = min(max(0, (current ?? -1) + delta), hits.count - 1)
            explorer.selection = hits[next].path
            proxy.scrollTo(hits[next].path)
            return .handled
        case .return:
            guard let current else { return .ignored }
            actions.activate(ExplorerActions.fileNode(hits[current].path), true)
            return .handled
        case .escape:
            onClearFilter()
            return .handled
        default:
            return .ignored
        }
    }
}
