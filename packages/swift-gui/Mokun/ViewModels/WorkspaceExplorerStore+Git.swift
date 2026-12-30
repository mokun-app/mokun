import Foundation

extension WorkspaceExplorerStore {
    /// Keeps the tree's git marks true while it is on screen: a commit or a checkout changes them without
    /// touching a file, so no change notification arrives. Ends with the calling task.
    func followGit() async {
        guard profile.usesGit else { return }
        while !Task.isCancelled {
            await refreshGitMarks()
            try? await Task.sleep(for: .seconds(WorkspaceGitStatusLoader.pollInterval))
        }
    }

    func refreshGitMarks() async {
        guard let root = workspaceRoot, profile.usesGit else { return }
        let git = await WorkspaceGitStatusLoader.load(workspaceRoot: root)
        guard !Task.isCancelled, workspaceRoot == root, profile.usesGit else { return }
        setDecorations(ExplorerDecorations.git(git))
    }
}
