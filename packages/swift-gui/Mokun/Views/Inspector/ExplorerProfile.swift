import SwiftUI

/// Which folder an explorer shows and what surrounds it. One tree, three
/// profiles: the project workspace of code mode (editor, git, project map), the
/// chat's own copy of it (a git worktree, the same surroundings) and the chat's
/// working folder (runtime-scoped search / file operations, the
/// chat's own changes instead of git).
enum ExplorerProfile: Equatable, Sendable {
    case workspace
    case workingCopy
    case workingFolder

    var wireRoot: WorkspaceFileRoot {
        switch self {
        case .workspace: return .workspace
        case .workingCopy: return .workingCopy
        case .workingFolder: return .workingFolder
        }
    }

    var usesGit: Bool { self != .workingFolder }
    var usesEditor: Bool { self != .workingFolder }

    /// Per-root expansion key. A working folder that is also a project
    /// workspace keeps its own set, so the two trees never share state.
    func expansionKey(for root: String) -> String {
        MokunDefaultsKey.explorerExpanded(root: root, isWorkingFolder: self == .workingFolder)
    }

    /// The path `revertCheckpointFile` takes for an operation's undo: the runtime names it when
    /// the checkpoint plane spells it differently, and always does for a working folder.
    func undoPath(of result: WorkspaceFileOperationResult) -> String? {
        result.undoPath ?? (self == .workingFolder ? nil : result.path)
    }
}

/// What a row's decoration slot shows: a git letter in code mode, the chat's
/// own change in a working folder.
enum ExplorerDecoration: Equatable {
    case git(GitPathStatus)
    case created
    case changed

    init?(_ change: WorkingFolderChange) {
        switch change.kind {
        case .created: self = .created
        case .modified: self = .changed
        case .deleted: return nil
        }
    }

    var gitStatus: GitPathStatus? {
        if case .git(let status) = self { return status }
        return nil
    }

    var tint: Color {
        switch self {
        case .git(let status): return status.color
        case .created: return MokunTheme.success
        case .changed: return MokunTheme.warning
        }
    }

    /// Git ignores mark nothing on a row; chat changes always do.
    var marksRow: Bool { gitStatus != .ignored }

    var badge: String {
        switch self {
        case .git(let status): return status.badge
        case .created: return String(localized: "new", comment: "Row tag: a file created in this chat")
        case .changed: return String(localized: "changed", comment: "Row tag: a file changed in this chat")
        }
    }

    var badgeFont: Font {
        gitStatus == nil
            ? MokunType.chrome(MokunType.badge, weight: .semibold)
            : MokunType.mono(MokunType.badge, weight: .bold)
    }

    var fileHelp: String? {
        switch self {
        case .git: return nil
        case .created: return String(localized: "Created in this chat")
        case .changed: return String(localized: "Changed in this chat")
        }
    }

    var folderHelp: String {
        gitStatus == nil ? String(localized: "Contains files changed in this chat") : String(localized: "Contains changed files")
    }

    /// Strongest decoration wins a folder's roll-up dot.
    fileprivate var rank: Int {
        switch self {
        case .git(let status):
            switch status {
            case .conflict: return 6
            case .modified: return 5
            case .deleted: return 4
            case .renamed: return 3
            case .added, .copied: return 2
            case .untracked: return 1
            case .ignored, .unknown: return 0
            }
        case .changed: return 5
        case .created: return 2
        }
    }
}

enum ExplorerDecorations {
    static func git(_ statuses: [String: GitPathStatus]) -> [String: ExplorerDecoration] {
        statuses.mapValues(ExplorerDecoration.git)
    }

    /// The chat's changes by path; a deletion has no row to mark.
    static func chat(_ changes: [WorkingFolderChange]) -> [String: ExplorerDecoration] {
        var result: [String: ExplorerDecoration] = [:]
        for change in changes {
            if let decoration = ExplorerDecoration(change) { result[change.path] = decoration }
        }
        return result
    }

    /// Strongest decoration among each folder's descendants — the dot a folder
    /// row shows. Ignored files never mark their folders.
    static func folderRollUp(_ decorations: [String: ExplorerDecoration]) -> [String: ExplorerDecoration] {
        var result: [String: ExplorerDecoration] = [:]
        for (path, decoration) in decorations where decoration.marksRow {
            for folder in ExplorerTreeModel.ancestors(of: path) {
                if let existing = result[folder], existing.rank >= decoration.rank { continue }
                result[folder] = decoration
            }
        }
        return result
    }
}
