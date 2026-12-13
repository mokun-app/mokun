import Foundation

/// Keyboard navigation of the explorer tree: selection moves, expand / collapse
/// and type-ahead. Only selection and expansion change here.
extension WorkspaceExplorerStore {
    func moveSelection(by delta: Int) {
        selection = ExplorerTreeModel.moved(from: selection, by: delta, in: rows)
        scrollToSelection()
    }

    func selectEdge(last: Bool) {
        selection = last ? rows.last?.id : rows.first?.id
        scrollToSelection()
    }

    /// → : open a folder, or step into its first child when already open.
    func expandOrDescend() {
        guard let node = selectedNode, node.isDirectory else { return }
        if expanded.contains(node.relativePath) {
            if let index = ExplorerTreeModel.index(of: node.relativePath, in: rows),
               rows.indices.contains(index + 1), rows[index + 1].depth > rows[index].depth {
                selection = rows[index + 1].id
            }
        } else {
            expand(node.relativePath)
        }
    }

    /// ← : close a folder, or step up to the parent.
    func collapseOrAscend() {
        guard let node = selectedNode else { return }
        if node.isDirectory, expanded.contains(node.relativePath) {
            collapse(node.relativePath)
        } else {
            let parent = ExplorerTreeModel.parentPath(of: node.relativePath)
            if !parent.isEmpty { selection = parent }
        }
        scrollToSelection()
    }

    func typeAhead(_ character: String) {
        let now = Date()
        typeAheadBuffer = now.timeIntervalSince(typeAheadAt) > 0.8 ? character : typeAheadBuffer + character
        typeAheadAt = now
        if let match = ExplorerTreeModel.typeAheadMatch(prefix: typeAheadBuffer, after: selection, in: rows) {
            selection = match
            scrollToSelection()
        }
    }
}
