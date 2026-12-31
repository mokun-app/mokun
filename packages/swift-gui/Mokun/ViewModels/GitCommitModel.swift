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
    /// Part of the commit unless the user says otherwise.
    let included: Bool
    /// It may hold credentials, so choosing all files leaves it out.
    var sensitive: Bool?
    /// The chat changed it on top of open work that is not the chat's.
    var otherChanges: Bool?

    var id: String { path }
}

enum GitCommitOutcome: Equatable {
    case committed
    /// Git knows no author; the user sets one in git.
    case identityMissing
    case failed(String)
}

@MainActor
protocol GitCommitting: AnyObject {
    func loadGitCommitFiles() async throws -> [GitCommitFile]
    /// The message Mokun wrote; nil when it could not.
    func draftGitCommitMessage(paths: [String]) async -> String?
    func commitGitFiles(paths: [String], message: String) async -> GitCommitOutcome
}

extension MokunAPIService: GitCommitting {
    func loadGitCommitFiles() async throws -> [GitCommitFile] {
        let raw = try await performActionRaw(method: "loadGitCommitFiles", params: [:]) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true, let files = raw["files"] else {
            throw APIError.serverError(raw["error"] as? String ?? String(localized: "The changed files could not be read."))
        }
        return try JSONDecoder().decode([GitCommitFile].self, from: JSONSerialization.data(withJSONObject: files))
    }

    func draftGitCommitMessage(paths: [String]) async -> String? {
        // A model writes it, so it may take longer than an ordinary call.
        let raw = try? await performActionRaw(method: "draftGitCommitMessage", params: ["paths": paths], timeout: 90)
        return (raw as? [String: Any])?["message"] as? String
    }

    func commitGitFiles(paths: [String], message: String) async -> GitCommitOutcome {
        do {
            let raw = try await performActionRaw(method: "commitGitFiles", params: ["paths": paths, "message": message])
            let result = raw as? [String: Any] ?? [:]
            if result["success"] as? Bool == true { return .committed }
            if result["identityMissing"] as? Bool == true { return .identityMissing }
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
    var selected: Set<String> = []
    private(set) var files: [GitCommitFile]?
    private(set) var isWriting = false
    private(set) var isCommitting = false
    private var draft: String?
    var notice: String?
    @ObservationIgnored private let git: any GitCommitting
    @ObservationIgnored private var work: Task<Void, Never>?

    init(git: any GitCommitting) {
        self.git = git
    }

    /// The message in the field is Mokun's, untouched.
    var isDrafted: Bool { draft != nil && message == draft }

    /// The message's first line, as git lists the commit.
    var subject: String {
        message.trimmingCharacters(in: .whitespacesAndNewlines).components(separatedBy: .newlines).first ?? ""
    }

    /// The chosen files in the order the card lists them.
    var chosen: [String] { files?.map(\.path).filter(selected.contains) ?? [] }

    /// Every file, but for those that may hold credentials.
    var includesAll: Bool {
        get { selected.isSuperset(of: ordinary) }
        set { if newValue { selected.formUnion(ordinary) } else { selected = [] } }
    }

    private var ordinary: [String] { (files ?? []).filter { $0.sensitive != true }.map(\.path) }

    var canCommit: Bool {
        !chosen.isEmpty && !isCommitting && !isWriting
            && !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    func load() async {
        do {
            let found = try await git.loadGitCommitFiles()
            files = found
            selected = Set(found.filter(\.included).map(\.path))
            if !found.isEmpty { await write() }
        } catch {
            files = []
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
        var asked = chosen
        var written = await git.draftGitCommitMessage(paths: asked)
        while !Task.isCancelled, message == before, !chosen.isEmpty, chosen != asked {
            asked = chosen
            written = await git.draftGitCommitMessage(paths: asked)
        }
        isWriting = false
        guard !Task.isCancelled, message == before else { return }
        if let written {
            draft = written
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
        let outcome = await git.commitGitFiles(paths: chosen, message: message)
        isCommitting = false
        switch outcome {
        case .committed: return true
        case .identityMissing:
            notice = Self.identityMissingText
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

    func cancelPendingWork() {
        work?.cancel()
        work = nil
    }
}
