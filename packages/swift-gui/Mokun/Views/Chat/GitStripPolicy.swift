import Foundation

/// `runGitStripAction` actions (runtime `ipc/git-strip-actions.ts`).
enum GitStripAction: String, CaseIterable, Sendable {
    case commit
    case commitPush = "commit_push"
    case createPR = "create_pr"
    case createDraftPR = "create_draft_pr"
    case fixCI = "fix_ci"

    var title: String {
        switch self {
        case .commit: return String(localized: "Commit")
        case .commitPush: return String(localized: "Commit and push")
        case .createPR: return String(localized: "Create PR")
        case .createDraftPR: return String(localized: "Create draft PR")
        case .fixCI: return String(localized: "Fix CI")
        }
    }
}

/// What a strip control does: a runtime action, or opening the PR page.
enum GitStripCommand: Equatable, Sendable {
    case run(GitStripAction)
    case viewPullRequest(URL)
    /// The chat's own worktree into the branch the project folder has checked out.
    case mergeWorktree(base: String)

    var title: String {
        switch self {
        case .run(let action): return action.title
        case .viewPullRequest: return String(localized: "View PR")
        case .mergeWorktree(let base): return String(localized: "Merge into \(base)…")
        }
    }
}

struct GitStripMenuItem: Equatable, Identifiable, Sendable {
    let command: GitStripCommand
    var isEnabled = true
    /// Why a disabled item is disabled.
    var disabledReason: String? = nil

    var id: String { command.title }
}

/// What the strip offers of a chat's own worktree; nil for a chat in the project folder.
struct GitStripMerge: Equatable, Sendable {
    let base: String
    let hasWork: Bool
    let isRunning: Bool

    var blockReason: String? {
        if isRunning { return SessionWorktreeDiscardPolicy.runningText }
        return hasWork ? nil : String(localized: "Nothing to merge yet")
    }

    var item: GitStripMenuItem {
        GitStripMenuItem(command: .mergeWorktree(base: base), isEnabled: blockReason == nil, disabledReason: blockReason)
    }
}

/// What stands next to the PR number, the most pressing first; `none` draws nothing.
enum GitStripCheckGlyph: Equatable, Sendable {
    case none
    case pending
    case passing
    case failing
    case conflicted

    init(_ pr: GitPullRequestStatus) {
        if pr.conflicted == true, pr.isOpenOrDraft, pr.checks.state != "failing" {
            self = .conflicted
            return
        }
        switch pr.checks.state {
        case "pending": self = .pending
        case "passing": self = .passing
        case "failing": self = .failing
        default: self = .none
        }
    }
}

/// Pure decisions of the git strip (split-button primary + chevron menu).
/// The runtime owns git and `gh`; this only maps its snapshot to controls.
enum GitStripPolicy {
    static func canUsePullRequests(_ strip: GitStripSnapshot) -> Bool {
        strip.hasRemote && strip.ghAvailable
    }

    static func checksFailing(_ strip: GitStripSnapshot) -> Bool {
        guard let pr = strip.pullRequest, pr.isOpenOrDraft else { return false }
        return GitStripCheckGlyph(pr) == .failing
    }

    /// Offered for an open pull request no other chat looks after, and as long as one is looked after.
    static func offersCare(_ strip: GitStripSnapshot) -> Bool {
        strip.care != nil || (strip.pullRequest?.isOpenOrDraft == true && strip.careElsewhere != true)
    }

    /// What keeps the care from going on by itself.
    static func careProblem(_ care: PullRequestCare) -> String? {
        if !care.stuckChecks.isEmpty {
            return String(localized: "Failed again after a fix: \(care.stuckChecks.joined(separator: ", "))")
        }
        return care.unreachable == true ? String(localized: "GitHub cannot be reached right now.") : nil
    }

    private static func pullRequestURL(_ strip: GitStripSnapshot) -> URL? {
        strip.pullRequest.flatMap { URL(string: $0.url) }
    }

    /// What git is in the middle of, with the files still in conflict.
    static func unfinishedLabel(_ operation: GitUnfinishedOperation) -> String? {
        let state: String
        switch operation.kind {
        case "rebase": state = String(localized: "Rebase not finished")
        case "merge": state = String(localized: "Merge not finished")
        case "cherry_pick": state = String(localized: "Cherry-pick not finished")
        case "revert": state = String(localized: "Revert not finished")
        default: return nil
        }
        guard operation.conflicts > 0 else { return state }
        return "\(state) · \(String(localized: "\(operation.conflicts) conflicts", comment: "Files with merge conflicts"))"
    }

    /// A commit of the whole tree, a push or a merge in the middle of a rebase lands on no branch.
    private static func rebaseBlockReason(_ strip: GitStripSnapshot) -> String? {
        strip.unfinished?.kind == "rebase" ? String(localized: "Finish or abort the rebase first.") : nil
    }

    static func primary(for strip: GitStripSnapshot, merge: GitStripMerge? = nil) -> GitStripMenuItem {
        if rebaseBlockReason(strip) != nil { return commitItem(strip) }
        if let pr = strip.pullRequest, pr.isOpenOrDraft {
            if checksFailing(strip) { return GitStripMenuItem(command: .run(.fixCI)) }
            if let url = pullRequestURL(strip) { return GitStripMenuItem(command: .viewPullRequest(url)) }
        }
        if strip.pullRequest == nil, canUsePullRequests(strip) { return GitStripMenuItem(command: .run(.createPR)) }
        if strip.changedFiles == 0, let merge, merge.blockReason == nil { return merge.item }
        return commitItem(strip)
    }

    private static func commitItem(_ strip: GitStripSnapshot) -> GitStripMenuItem {
        let reason = rebaseBlockReason(strip) ?? (strip.changedFiles > 0 ? nil : nothingToCommit)
        return GitStripMenuItem(command: .run(.commit), isEnabled: reason == nil, disabledReason: reason)
    }

    private static var nothingToCommit: String { String(localized: "Nothing to commit") }

    private static func pushBlockReason(_ strip: GitStripSnapshot) -> String? {
        if let reason = rebaseBlockReason(strip) { return reason }
        if !strip.hasRemote { return String(localized: "This repository has no remote.") }
        return strip.changedFiles == 0 && strip.ahead == 0 ? nothingToCommit : nil
    }

    static func menuItems(for strip: GitStripSnapshot, merge: GitStripMerge? = nil) -> [GitStripMenuItem] {
        let pushBlocked = pushBlockReason(strip)
        var items: [GitStripMenuItem] = [
            commitItem(strip),
            GitStripMenuItem(command: .run(.commitPush), isEnabled: pushBlocked == nil, disabledReason: pushBlocked)
        ]
        if strip.pullRequest == nil {
            let reason = pullRequestBlockReason(strip)
            items.append(GitStripMenuItem(command: .run(.createPR), isEnabled: reason == nil, disabledReason: reason))
            items.append(GitStripMenuItem(command: .run(.createDraftPR), isEnabled: reason == nil, disabledReason: reason))
        }
        if checksFailing(strip) {
            items.append(GitStripMenuItem(command: .run(.fixCI)))
        }
        if let merge {
            let reason = rebaseBlockReason(strip) ?? merge.blockReason
            items.append(GitStripMenuItem(command: merge.item.command, isEnabled: reason == nil, disabledReason: reason))
        }
        if let url = pullRequestURL(strip) {
            items.append(GitStripMenuItem(command: .viewPullRequest(url)))
        }
        return items
    }

    static func pullRequestBlockReason(_ strip: GitStripSnapshot) -> String? {
        if let reason = rebaseBlockReason(strip) { return reason }
        if !strip.hasRemote { return String(localized: "This repository has no remote.") }
        if !strip.ghAvailable { return String(localized: "Install and sign in to the GitHub CLI (gh) to create pull requests.") }
        return nil
    }
}
