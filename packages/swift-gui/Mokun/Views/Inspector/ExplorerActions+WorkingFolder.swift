import AppKit
import MokunGUIKit
import SwiftUI

/// What a click on a working-folder file does. Canvas shows what it can render
/// beside the chat; anything else belongs to the app macOS picks for it.
enum WorkingFolderOpenTarget: Equatable {
    case canvas
    case defaultApp

    static func forFile(at absolutePath: String) -> WorkingFolderOpenTarget {
        CanvasRenderer.canOpen(path: absolutePath) ? .canvas : .defaultApp
    }
}

extension ExplorerActions {
    /// Open, Reveal, Copy Path — and, only in a writable folder, the file operations.
    @ViewBuilder
    func workingFolderContextMenu(for node: WorkspaceFileNode) -> some View {
        let folder = node.isDirectory ? node.relativePath : ExplorerTreeModel.parentPath(of: node.relativePath)
        if !node.isDirectory {
            Button("Open") { activate(node, true) }
        }
        Button("Reveal in Finder") {
            if let path = absolutePath(node) {
                NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
            }
        }
        Button("Copy path") { if let path = absolutePath(node) { copy(path) } }
        if canMutate {
            Divider()
            Button("New file…") {
                explorer.selection = node.relativePath
                explorer.beginNewEntry(folder: false, in: folder)
            }
            Button("New folder…") {
                explorer.selection = node.relativePath
                explorer.beginNewEntry(folder: true, in: folder)
            }
            Divider()
            Button("Rename…") { explorer.beginRename(node.relativePath) }
            Button("Duplicate") { Task { await explorer.duplicate(node.relativePath) } }
            Button("Delete…", role: .destructive) { requestDelete(node) }
        }
    }

    /// Opens a working-folder file where it reads best: Canvas, else its default app.
    func openWorkingFolderFile(_ node: WorkspaceFileNode, canvas: ChatCanvasStore, sessionId: String?) {
        guard let path = absolutePath(node) else { return }
        switch WorkingFolderOpenTarget.forFile(at: path) {
        case .canvas: canvas.open(path: path, sessionId: sessionId)
        case .defaultApp: NSWorkspace.shared.open(URL(fileURLWithPath: path))
        }
    }
}
