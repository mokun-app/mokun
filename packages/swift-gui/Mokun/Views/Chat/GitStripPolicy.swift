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

    var title: String {
        switch self {
        case .run(let action): return action.title
        case .viewPullRequest: return String(localized: "View PR")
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

/// CI glyph next to the PR chip; `none` draws nothing.
enum GitStripCheckGlyph: Equatable, Sendable {
    case none
    case pending
    case passing
    case failing

    init(wire: String) {
        switch wire {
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
        return GitStripCheckGlyph(wire: pr.checks.state) == .failing
    }

    private static func pullRequestURL(_ strip: GitStripSnapshot) -> URL? {
        strip.pullRequest.flatMap { URL(string: $0.url) }
    }

    static func primaryCommand(for strip: GitStripSnapshot) -> GitStripCommand {
        if let pr = strip.pullRequest, pr.isOpenOrDraft {
            if checksFailing(strip) { return .run(.fixCI) }
            if let url = pullRequestURL(strip) { return .viewPullRequest(url) }
        }
        if strip.pullRequest == nil, canUsePullRequests(strip) { return .run(.createPR) }
        return .run(.commit)
    }

    static func menuItems(for strip: GitStripSnapshot) -> [GitStripMenuItem] {
        var items: [GitStripMenuItem] = [
            GitStripMenuItem(command: .run(.commit)),
            GitStripMenuItem(
                command: .run(.commitPush),
                isEnabled: strip.hasRemote,
                disabledReason: strip.hasRemote ? nil : String(localized: "This repository has no remote.")
            )
        ]
        if strip.pullRequest == nil {
            let reason = pullRequestBlockReason(strip)
            items.append(GitStripMenuItem(command: .run(.createPR), isEnabled: reason == nil, disabledReason: reason))
            items.append(GitStripMenuItem(command: .run(.createDraftPR), isEnabled: reason == nil, disabledReason: reason))
        }
        if checksFailing(strip) {
            items.append(GitStripMenuItem(command: .run(.fixCI)))
        }
        if let url = pullRequestURL(strip) {
            items.append(GitStripMenuItem(command: .viewPullRequest(url)))
        }
        return items
    }

    static func pullRequestBlockReason(_ strip: GitStripSnapshot) -> String? {
        if !strip.hasRemote { return String(localized: "This repository has no remote.") }
        if !strip.ghAvailable { return String(localized: "Install and sign in to the GitHub CLI (gh) to create pull requests.") }
        return nil
    }
}
