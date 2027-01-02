import Foundation

// Wire models of the git strip (runtime `ipc/workspace-git-strip.ts`), rendered as they come.

struct GitStripSnapshot: Codable, Hashable, Sendable {
    let root: String
    let repoName: String
    /// Nil when HEAD is detached.
    let branch: String?
    let additions: Int
    let deletions: Int
    let changedFiles: Int
    let hasRemote: Bool
    /// Commits not on the upstream yet; nil without an upstream.
    let ahead: Int?
    let ghAvailable: Bool
    let pullRequest: GitPullRequestStatus?
    /// Set while the chat looks after a pull request.
    var care: PullRequestCare? = nil
    /// Another chat looks after the pull request.
    var careElsewhere: Bool? = nil
    /// Set while git is in the middle of a rebase, merge, pick or revert.
    var unfinished: GitUnfinishedOperation? = nil
}

struct GitUnfinishedOperation: Codable, Hashable, Sendable {
    /// `rebase` / `merge` / `cherry_pick` / `revert`.
    let kind: String
    /// The branch a rebase moves, while HEAD is detached.
    var branch: String? = nil
    let conflicts: Int
}

/// What a chat does for the pull request it looks after (runtime `PullRequestCareView`).
struct PullRequestCare: Codable, Hashable, Sendable {
    let number: Int
    let fixChecks: Bool
    let answerComments: Bool
    let pushWithoutAsking: Bool
    /// Checks that failed again after a fix and wait for the user.
    let stuckChecks: [String]
    /// The last look at GitHub failed.
    var unreachable: Bool? = nil

    var options: PullRequestCareOptions {
        PullRequestCareOptions(fixChecks: fixChecks, answerComments: answerComments, pushWithoutAsking: pushWithoutAsking)
    }
}

/// `setPullRequestCare` options.
struct PullRequestCareOptions: Equatable, Sendable {
    var fixChecks = true
    var answerComments = true
    var pushWithoutAsking = false
}

struct GitPullRequestStatus: Codable, Hashable, Sendable {
    let number: Int
    let url: String
    let title: String
    /// `open` / `draft` / `merged` / `closed`.
    let state: String
    let branch: String
    let checks: GitPullRequestChecks
    /// It conflicts with its base branch.
    var conflicted: Bool? = nil

    var isOpenOrDraft: Bool { state == "open" || state == "draft" }
}

struct GitPullRequestChecks: Codable, Hashable, Sendable {
    /// `none` / `pending` / `passing` / `failing`.
    let state: String
    let total: Int
    let passed: Int
    let failed: Int
    let pending: Int
    let failing: [GitFailingCheck]
}

struct GitFailingCheck: Codable, Hashable, Sendable {
    let name: String
    var url: String? = nil
}
