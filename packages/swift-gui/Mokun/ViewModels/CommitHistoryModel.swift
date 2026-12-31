import Foundation
import Observation

/// One commit of the chat's branch (runtime `ipc/workspace-git-history.ts`).
struct HistoryCommit: Decodable, Equatable, Identifiable {
    let id: String
    let shortId: String
    let title: String
    let author: String
    /// In milliseconds since the epoch.
    let time: Double
    /// No remote branch has it yet; always false without a remote.
    let unpushed: Bool
}

struct HistoryPage: Decodable, Equatable {
    var repo: Bool
    var commits: [HistoryCommit]
    var more: Bool
}

struct HistoryFile: Decodable, Identifiable {
    let path: String
    let patch: String
    let insertions: Int
    let deletions: Int
    let tooLarge: Bool?

    var id: String { path }
}

struct HistoryDetail: Decodable {
    /// The message below the title.
    let body: String
    let files: [HistoryFile]
    /// What an attachment about this commit says.
    let about: String
}

enum CommitUndoOutcome: Equatable {
    /// The id of the commit that takes it back.
    case made(String)
    /// The runtime's reason; the working copy is as before.
    case refused(reason: String, files: [String])
}

@MainActor
protocol CommitHistoryReading: AnyObject {
    func loadCommits(query: String, skip: Int) async throws -> HistoryPage
    func loadCommit(_ id: String) async throws -> HistoryDetail
    func undoCommit(_ id: String) async -> CommitUndoOutcome
}

extension MokunAPIService: CommitHistoryReading {
    private func history<Answer: Decodable>(_ method: String, _ params: [String: Any]) async throws -> Answer {
        let raw = try await performActionRaw(method: method, params: params) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true else {
            throw APIError.serverError(raw["error"] as? String ?? method)
        }
        return try JSONDecoder().decode(Answer.self, from: JSONSerialization.data(withJSONObject: raw))
    }

    func loadCommits(query: String, skip: Int) async throws -> HistoryPage {
        try await history("loadGitHistory", ["query": query, "skip": skip])
    }

    func loadCommit(_ id: String) async throws -> HistoryDetail {
        try await history("loadGitHistoryCommit", ["id": id])
    }

    func undoCommit(_ id: String) async -> CommitUndoOutcome {
        let raw = try? await performActionRaw(method: "revertGitCommit", params: ["id": id])
        let answer = raw as? [String: Any] ?? [:]
        if answer["success"] as? Bool == true { return .made(answer["hash"] as? String ?? "") }
        return .refused(reason: answer["reason"] as? String ?? "", files: answer["files"] as? [String] ?? [])
    }
}

/// The commits beside a chat: the list with its search and pages, and the commit that is open.
@MainActor
@Observable
final class CommitHistoryModel {
    struct Group: Identifiable {
        /// Nil where a heading would say nothing: everything is pushed, or there is no remote.
        let title: String?
        let commits: [HistoryCommit]
        var id: String { commits.first?.id ?? "" }
    }

    var query = ""
    private(set) var page: HistoryPage?
    private(set) var failed = false
    private(set) var isUndoing = false
    private(set) var refusal: String?
    var selected: HistoryCommit? { didSet { if selected != oldValue { refusal = nil } } }
    @ObservationIgnored private let git: any CommitHistoryReading
    @ObservationIgnored private var slot = LatestTaskSlot()

    /// A pause in typing, before the whole branch is searched.
    static let searchDelay = Duration.milliseconds(200)

    init(git: any CommitHistoryReading) {
        self.git = git
    }

    var groups: [Group] {
        let commits = page?.commits ?? []
        let waiting = commits.filter(\.unpushed)
        guard !waiting.isEmpty else { return commits.isEmpty ? [] : [Group(title: nil, commits: commits)] }
        return [
            Group(title: String(localized: "Not pushed yet"), commits: waiting),
            Group(title: String(localized: "Pushed"), commits: commits.filter { !$0.unpushed })
        ].filter { !$0.commits.isEmpty }
    }

    /// The first page again; the pages loaded below stay while it is unchanged.
    func reload() async {
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        let first = try? await git.loadCommits(query: search, skip: 0)
        guard !Task.isCancelled, search == query.trimmingCharacters(in: .whitespacesAndNewlines) else { return }
        failed = first == nil
        guard let first else { return }
        let shown = page?.commits ?? []
        let unchanged = page?.repo == first.repo && !first.commits.isEmpty && shown.starts(with: first.commits)
        if !unchanged, page != first { page = first }
    }

    func loadMore() {
        guard let shown = page, shown.more else { return }
        let search = query.trimmingCharacters(in: .whitespacesAndNewlines)
        slot.start { [weak self] isCurrent in
            guard let next = try? await self?.git.loadCommits(query: search, skip: shown.commits.count) else { return }
            guard let self, isCurrent(), page == shown else { return }
            page = HistoryPage(repo: next.repo, commits: shown.commits + next.commits, more: next.more)
        }
    }

    func detail(of commit: HistoryCommit) async -> HistoryDetail? {
        try? await git.loadCommit(commit.id)
    }

    /// Takes a commit back in a new one and opens that.
    func undo(_ commit: HistoryCommit) async {
        guard !isUndoing else { return }
        isUndoing = true
        refusal = nil
        let outcome = await git.undoCommit(commit.id)
        isUndoing = false
        switch outcome {
        case .made(let id):
            await reload()
            selected = page?.commits.first { $0.id == id }
        case .refused(let reason, let files):
            refusal = Self.refusalText(reason, files: files)
        }
    }

    static func refusalText(_ reason: String, files: [String]) -> String {
        switch reason {
        case "conflict":
            String(localized: "Later commits changed the same lines in \(files.joined(separator: ", ")). Nothing was changed.")
        case "local_changes":
            String(localized: "Your uncommitted changes are in the way. Commit or discard them, then try again.")
        case "nothing_left": String(localized: "Nothing of this commit is left to undo.")
        case "unfinished": String(localized: "A merge, rebase or revert is not finished yet. Finish it first.")
        case "not_on_branch": String(localized: "This commit is no longer on this branch.")
        case "identity":
            String(localized: "Git does not know who you are yet. Set user.name and user.email in git, then try again.")
        case "running": String(localized: "Mokun is still working in this chat. Try again when it is done.")
        default: String(localized: "The commit could not be undone. Nothing was changed.")
        }
    }
}
