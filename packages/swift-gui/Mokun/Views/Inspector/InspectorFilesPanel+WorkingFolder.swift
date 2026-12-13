import SwiftUI

/// The working-folder profile of the explorer panel: what the chat may do
/// there, which files it changed, and how a delivered file is shown.
extension InspectorFilesPanel {
    /// The store has switched to this panel's folder and profile; until then it still holds the previous tree.
    var isBound: Bool {
        explorer.profile == profile && explorer.workspaceRoot == (workspaceRoot?.isEmpty == false ? workspaceRoot : nil)
    }

    /// Nothing may change in a working folder until the runtime says it is writable.
    var canMutate: Bool { profile == .workspace || folderStatus.status.isWritable }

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
