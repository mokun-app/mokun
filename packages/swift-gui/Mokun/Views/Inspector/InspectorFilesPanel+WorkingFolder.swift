import SwiftUI

/// The working-folder profile of the explorer panel: what the chat may do
/// there, which files it changed, and how a delivered file is shown.
extension InspectorFilesPanel {
    var openPageInCanvas: ((String) -> Void)? {
        { path in canvasStore.open(path: path, sessionId: apiService.displayedSessionId) }
    }

    /// The runtime attaches the workspace it serves; the page is its workspace-relative path. The
    /// window's one Open in Design dialog asks where the design goes.
    var openPageInDesign: ((String) -> Void)? {
        guard let designStore, let folder = workspaceRoot, let project = apiService.scope?.workspaceRoot else { return nil }
        return { path in
            let file = URL(fileURLWithPath: folder).appendingPathComponent(path).path
            guard let page = CodeDesignSeed.page(forAbsolutePath: file, workspaceRoot: project) else { return }
            designStore.openInDesignRequest = OpenInDesignRequest(
                name: (page as NSString).lastPathComponent, source: .workspace(seedPage: page))
        }
    }

    @ViewBuilder
    var rootContextMenu: some View {
        if canMutate {
            Button("New file…") { explorer.beginNewEntry(folder: false, in: "") }
            Button("New folder…") { explorer.beginNewEntry(folder: true, in: "") }
            Divider()
        }
        Button("Collapse folders") { explorer.collapseAll() }
        Button("Refresh") { explorer.reload() }
    }

    /// The store has switched to this panel's folder and profile; until then it still holds the previous tree.
    var isBound: Bool {
        explorer.profile == profile && explorer.workspaceRoot == (workspaceRoot?.isEmpty == false ? workspaceRoot : nil)
    }

    /// Nothing may change in a working folder until the runtime says it is writable.
    var canMutate: Bool { profile.usesEditor || folderStatus.status.isWritable }

    var folderIndex: FolderIndexPresentation? {
        guard let root = workspaceRoot else { return nil }
        return apiService.workspace.folderIndexProgress.map { FolderIndexPresentation(progress: $0, folderPath: root) }
    }

    func refreshStatus() {
        guard profile == .workingFolder else { return }
        Task { await syncFolderStatus() }
    }

    /// Loads the chat's changes into the tree and shows the one that just landed.
    func syncFolderStatus() async {
        let arrived = await folderStatus.refresh()
        explorer.applyChanges(folderStatus.status.presentChanges)
        guard !isFiltering, explorer.inlineEdit == nil, let first = arrived.first else { return }
        explorer.revealChange(first)
    }

    /// A delivered file inside the folder: show it here, but only when this tab is the one on screen.
    func revealDeliverable(_ note: Notification) {
        guard profile == .workingFolder, !isFiltering, let root = workspaceRoot,
              let path = note.userInfo?["path"] as? String,
              let relative = ExplorerTreeModel.relativePath(of: path, under: root) else { return }
        explorer.revealChange(relative)
    }
}
