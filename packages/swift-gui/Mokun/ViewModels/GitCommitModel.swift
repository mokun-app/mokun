import Foundation
import Observation

/// One file a commit can hold (runtime `ipc/workspace-git-commit.ts`).
struct GitCommitFile: Decodable, Equatable, Identifiable {
    enum Change: String, Decodable {
        case added, modified, deleted
    }

    let path: String
    let change: Change
    let insertions: Int
    let deletions: Int
    /// Its size, for a file whose lines are not counted.
    var bytes: Int64?
    /// Part of the commit unless the user says otherwise.
    let included: Bool
    /// It may hold credentials, so choosing all files leaves it out.
    var sensitive: Bool?
    /// The chat changed it on top of open work that is not the chat's.
    var otherChanges: Bool?
    /// Of such a file, the hunks that are the chat's alone: the card starts with these.
    var chatHunks: [String]?
    /// Its hunks can be chosen one by one.
    var divisible: Bool?

    var id: String { path }
}

/// Why a commit cannot finish the merge yet (runtime `tools/git/git-unfinished-merge.ts`).
struct UnfinishedMerge: Equatable {
    /// Chosen files that still hold the marks between the two versions.
    let conflicts: [String]
    /// Files of the merge the commit would leave out.
    let leftOut: [String]

    init(_ raw: [String: Any]) {
        conflicts = raw["conflicts"] as? [String] ?? []
        leftOut = raw["leftOut"] as? [String] ?? []
    }

    var text: String {
        conflicts.isEmpty
            ? String(localized: "The merge goes into one commit with all its files. Still to be selected: \(leftOut.formatted(.list(type: .and, width: .narrow))).")
            : String(localized: "Both versions are still in \(conflicts.formatted(.list(type: .and, width: .narrow))). Decide there what stays, then commit.")
    }
}

enum GitCommitOutcome: Equatable {
    case committed
    /// Git knows no author; the user sets one in git.
    case identityMissing
    case unfinishedMerge(UnfinishedMerge)
    case failed(String)
}

@MainActor
protocol GitCommitting: AnyObject {
    func loadGitCommitFiles() async throws -> [GitCommitFile]
    func loadGitCommitHunks(path: String) async throws -> [GitCommitHunk]
    /// The message Mokun wrote; nil when it could not.
    func draftGitCommitMessage(for choice: GitCommitChoice) async -> String?
    func commitGitFiles(_ choice: GitCommitChoice, message: String) async -> GitCommitOutcome
}

extension MokunAPIService: GitCommitting {
    func loadGitCommitFiles() async throws -> [GitCommitFile] {
        let raw = try await performActionRaw(method: "loadGitCommitFiles", params: [:]) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true, let files = raw["files"] else {
            throw APIError.serverError(raw["error"] as? String ?? String(localized: "The changed files could not be read."))
        }
        return try JSONDecoder().decode([GitCommitFile].self, from: JSONSerialization.data(withJSONObject: files))
    }

    func loadGitCommitHunks(path: String) async throws -> [GitCommitHunk] {
        let raw = try await performActionRaw(method: "loadGitCommitHunks", params: ["path": path]) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true, let hunks = raw["hunks"] else {
            throw APIError.serverError(raw["error"] as? String ?? String(localized: "The changed files could not be read."))
        }
        return try JSONDecoder().decode([GitCommitHunk].self, from: JSONSerialization.data(withJSONObject: hunks))
    }

    func draftGitCommitMessage(paths: [String]) async -> String? {
        await draftGitCommitMessage(for: GitCommitChoice(paths: paths))
    }

    func draftGitCommitMessage(for choice: GitCommitChoice) async -> String? {
        // A model writes it, so it may take longer than an ordinary call.
        let raw = try? await performActionRaw(method: "draftGitCommitMessage", params: choice.params, timeout: 90)
        return (raw as? [String: Any])?["message"] as? String
    }

    func commitGitFiles(_ choice: GitCommitChoice, message: String) async -> GitCommitOutcome {
        do {
            let params = choice.params.merging(["message": message]) { $1 }
            let raw = try await performActionRaw(method: "commitGitFiles", params: params)
            let result = raw as? [String: Any] ?? [:]
            if result["success"] as? Bool == true { return .committed }
            if result["identityMissing"] as? Bool == true { return .identityMissing }
            if let merge = result["unfinishedMerge"] as? [String: Any] { return .unfinishedMerge(UnfinishedMerge(merge)) }
            return .failed(result["error"] as? String ?? String(localized: "The commit failed."))
        } catch {
            return .failed(error.localizedDescription)
        }
    }
}

/// A commit the user looks over before it happens: its files, and its message written by Mokun first.
@MainActor
@Observable
final class GitCommitModel {
    var message = ""
    private(set) var selection = GitCommitSelection()
    /// The hunks of the files opened so far; an empty list: the file can only go whole.
    private(set) var hunks: [String: [GitCommitHunk]] = [:]
    private(set) var opened: Set<String> = []
    private(set) var files: [GitCommitFile]?
    private(set) var isWriting = false
    private(set) var isCommitting = false
    private var draft: String?
    /// What the draft describes.
    private var draftedChoice: GitCommitChoice?
    var notice: String?
    @ObservationIgnored private let git: any GitCommitting
    @ObservationIgnored private var work: Task<Void, Never>?

    /// How long the files stay as they are before the message follows them.
    @ObservationIgnored private let choicePause: Duration

    init(git: any GitCommitting, choicePause: Duration = .milliseconds(700)) {
        self.git = git
        self.choicePause = choicePause
    }

    /// The message in the field is Mokun's, untouched.
    var isDrafted: Bool { draft != nil && message == draft }

    /// The message's first line, as git lists the commit.
    var subject: String {
        message.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: .newlines).first ?? ""
    }

    var choice: GitCommitChoice { selection.choice(among: files ?? []) }

    /// The chosen files in the order the card lists them.
    var chosen: [String] { choice.paths }

    /// Every file, but for those that may hold credentials.
    var includesAll: Bool {
        get { ordinary.allSatisfy { selection.extent(of: $0) == .whole } }
        set {
            if newValue { ordinary.forEach { selection.setWhole($0, true) } } else { selection = GitCommitSelection() }
            followChoice()
        }
    }

    /// Something of them goes in.
    var includesSome: Bool { ordinary.contains { selection.extent(of: $0) != .none } }

    private var ordinary: [String] { (files ?? []).filter { $0.sensitive != true }.map(\.path) }

    var canCommit: Bool {
        !chosen.isEmpty && !isCommitting && !isWriting
            && !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    func load() async {
        do {
            let found = try await git.loadGitCommitFiles()
            files = found
            selection = GitCommitSelection(startingWith: found)
            if !found.isEmpty { await write() }
        } catch {
            files = []
            notice = error.localizedDescription
        }
    }

    func setWhole(_ path: String, _ included: Bool) {
        selection.setWhole(path, included)
        followChoice()
    }

    func toggleHunk(_ id: String, of path: String) {
        selection.toggleHunk(id, of: path, offered: (hunks[path] ?? []).map(\.id))
        followChoice()
    }

    /// Mokun's own message follows the files: once the ticking pauses it is written for what is chosen now.
    /// A message the user touched stays, and one being written looks at the choice itself.
    private func followChoice() {
        guard isDrafted, !isWriting, !isCommitting else { return }
        start { model in
            guard (try? await Task.sleep(for: model.choicePause)) != nil,
                  model.isDrafted, model.choice != model.draftedChoice else { return }
            await model.write()
        }
    }

    /// Opens or closes a file's row; its hunks are read the first time.
    func toggleOpened(_ path: String) async {
        guard opened.remove(path) == nil else { return }
        opened.insert(path)
        guard hunks[path] == nil else { return }
        do {
            hunks[path] = try await git.loadGitCommitHunks(path: path)
        } catch {
            opened.remove(path)
            notice = error.localizedDescription
        }
    }

    /// Asks for a message for the chosen files, and again when others were chosen meanwhile.
    /// What the user types meanwhile stays.
    func write() async {
        guard !chosen.isEmpty, !isWriting else { return }
        isWriting = true
        notice = nil
        let before = message
        var asked = choice
        var written = await git.draftGitCommitMessage(for: asked)
        while !Task.isCancelled, message == before, !chosen.isEmpty, choice != asked {
            asked = choice
            written = await git.draftGitCommitMessage(for: asked)
        }
        isWriting = false
        guard !Task.isCancelled, message == before else { return }
        if let written {
            draft = written
            draftedChoice = asked
            message = written
        } else {
            notice = String(localized: "Mokun could not write a message right now. You can write it yourself.")
        }
    }

    /// True once the commit is made.
    func commit() async -> Bool {
        guard canCommit else { return false }
        isCommitting = true
        notice = nil
        let outcome = await git.commitGitFiles(choice, message: message)
        isCommitting = false
        switch outcome {
        case .committed: return true
        case .identityMissing:
            notice = Self.identityMissingText
        case .unfinishedMerge(let merge): notice = merge.text
        case .failed(let reason): notice = reason
        }
        return false
    }

    static var identityMissingText: String {
        String(localized: "Git does not know who you are yet. Set user.name and user.email in git, then commit again.")
    }

    func start(_ action: @escaping @MainActor (GitCommitModel) async -> Void) {
        work?.cancel()
        work = Task { [weak self] in
            guard let self else { return }
            await action(self)
        }
    }

    /// Waits for the work that is going on.
    func settle() async { await work?.value }

    func cancelPendingWork() {
        work?.cancel()
        work = nil
    }
}
