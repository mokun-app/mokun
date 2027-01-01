import Foundation
import Observation

/// What a merge of a chat's worktree would bring over (runtime `loadSessionWorktree`).
struct SessionWorktreeInfo: Decodable, Equatable {
    let branch: String
    /// The branch the project folder has checked out.
    let base: String
    let commits: Int
    let files: Int
    let uncommitted: [String]

    var hasWork: Bool { commits > 0 || !uncommitted.isEmpty }
}

/// The runtime's answer to `mergeSessionWorktree`: the refusals the dialog has words for are their own cases.
enum SessionWorktreeMergeOutcome: Equatable {
    case merged(base: String, worktreeRemoved: Bool)
    case conflict([String])
    case projectChanges([String])
    case identityMissing
    case running
    case refused(String)

    init(wire result: [String: Any]) {
        if result["success"] as? Bool == true {
            self = .merged(
                base: result["base"] as? String ?? "", worktreeRemoved: result["worktreeRemoved"] as? Bool ?? true
            )
            return
        }
        let files = result["files"] as? [String] ?? []
        switch result["code"] as? String ?? "" {
        case "conflict": self = .conflict(files)
        case "project_changes": self = .projectChanges(files)
        case "identity_missing": self = .identityMissing
        case "session_running": self = .running
        default: self = .refused(result["error"] as? String ?? "")
        }
    }
}

@MainActor
protocol SessionWorktreeMerging: AnyObject {
    func loadSessionWorktree(sessionId: String) async throws -> SessionWorktreeInfo
    func draftGitCommitMessage(paths: [String]) async -> String?
    func mergeSessionWorktree(sessionId: String, message: String?) async throws -> SessionWorktreeMergeOutcome
}

/// "Merge into main…": what the merge brings, the message for what is not committed yet, and what stood in
/// its way. Presentation state only: the runtime commits, merges and removes the worktree.
@MainActor
@Observable
final class SessionWorktreeMergeModel {
    enum Stage: Equatable {
        case ask
        case conflict([String])
        /// Refused for a reason only the user can clear.
        case blocked(String)
    }

    struct Report: Equatable {
        let message: String
        let isError: Bool
    }

    private(set) var info: SessionWorktreeInfo?
    private(set) var stage: Stage?
    private(set) var isWriting = false
    var message = ""
    /// What Mokun wrote into `message`: anything else in it is the user's and outlives the dialog.
    private var draft = ""
    /// The chat shown: everything above is about it.
    private var sessionId: String?
    /// The chats a merge is under way for; it goes on when another one is opened.
    private var merging: Set<String> = []

    var isMerging: Bool { sessionId.map(merging.contains) ?? false }

    var isPresented: Bool {
        get { stage != nil && info != nil }
        set { if !newValue { stage = nil } }
    }

    var needsMessage: Bool { info?.uncommitted.isEmpty == false }

    var canMerge: Bool {
        !isMerging && (!needsMessage || !message.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    /// What the menu says beside its entry; a chat without a worktree leaves it empty.
    func load(sessionId: String, git: any SessionWorktreeMerging) async {
        if self.sessionId != sessionId {
            info = nil
            stage = nil
            message = ""
            isWriting = false
        }
        self.sessionId = sessionId
        let loaded = try? await git.loadSessionWorktree(sessionId: sessionId)
        guard self.sessionId == sessionId, stage == nil else { return }
        info = loaded
    }

    /// Opens the dialog; a message for the uncommitted files is written meanwhile, and what the user types stays.
    func begin(git: any SessionWorktreeMerging) async {
        guard let info, let sessionId, info.hasWork, !isMerging else { return }
        if message == draft { message = "" }
        stage = .ask
        guard needsMessage, message.isEmpty else { return }
        isWriting = true
        let written = await git.draftGitCommitMessage(paths: info.uncommitted)
        guard self.sessionId == sessionId else { return }
        isWriting = false
        guard let written, stage == .ask, message.isEmpty else { return }
        draft = written
        message = written
    }

    /// Nil when the dialog comes back with what stood in the way.
    func merge(git: any SessionWorktreeMerging) async -> Report? {
        guard let info, let sessionId, canMerge else { return nil }
        merging.insert(sessionId)
        defer { merging.remove(sessionId) }
        let outcome: SessionWorktreeMergeOutcome
        do {
            outcome = try await git.mergeSessionWorktree(sessionId: sessionId, message: needsMessage ? message : nil)
        } catch {
            return Report(message: Self.failureText(error.localizedDescription), isError: true)
        }
        guard self.sessionId == sessionId else { return Self.report(outcome) }
        switch outcome {
        case .merged:
            self.info = nil
            message = ""
            return Self.report(outcome)
        case .running, .refused:
            return Self.report(outcome)
        case .conflict(let files):
            stage = .conflict(files)
        case .projectChanges(let files):
            stage = .blocked(Self.projectChangesText(files))
        case .identityMissing:
            stage = .blocked(GitCommitModel.identityMissingText)
        }
        // What was committed on the way is no longer uncommitted.
        await refresh(info, sessionId: sessionId, git: git)
        return nil
    }

    /// How a merge ended, in one sentence: all there is to say once another chat is open.
    private static func report(_ outcome: SessionWorktreeMergeOutcome) -> Report {
        switch outcome {
        case .merged(let base, let worktreeRemoved):
            Report(message: mergedText(base: base, worktreeRemoved: worktreeRemoved), isError: false)
        case .conflict(let files): Report(message: failureText(conflictText(files)), isError: true)
        case .projectChanges(let files): Report(message: projectChangesText(files), isError: true)
        case .identityMissing: Report(message: GitCommitModel.identityMissingText, isError: true)
        case .running: Report(message: SessionWorktreeDiscardPolicy.runningText, isError: true)
        case .refused(let reason): Report(message: failureText(reason), isError: true)
        }
    }

    private func refresh(_ before: SessionWorktreeInfo, sessionId: String, git: any SessionWorktreeMerging) async {
        let now = try? await git.loadSessionWorktree(sessionId: sessionId)
        if self.sessionId == sessionId { info = now ?? before }
    }

    // MARK: Words

    /// "3 files, 2 commits" under the menu entry.
    static func summary(_ info: SessionWorktreeInfo) -> String {
        guard info.hasWork else { return String(localized: "Nothing to merge yet") }
        let files = String(localized: "\(info.files) files")
        guard info.commits > 0 else { return files }
        return "\(files), \(String(localized: "\(info.commits) commits"))"
    }

    static func mergedText(base: String, worktreeRemoved: Bool) -> String {
        worktreeRemoved
            ? String(localized: "Merged into \(base). The chat continues in the project folder.")
            : String(localized: "Merged into \(base). The worktree stays, because it still holds files that were not committed.")
    }

    static func projectChangesText(_ files: [String]) -> String {
        String(localized: "Your project folder has uncommitted changes in \(files.formatted(.list(type: .and))). Commit or discard them first, then merge again.")
    }

    static func conflictText(_ files: [String]) -> String {
        if let only = files.first, files.count == 1 {
            return String(localized: "\((only as NSString).lastPathComponent) was changed on both sides")
        }
        return String(localized: "\(files.count) files were changed on both sides")
    }

    static func failureText(_ detail: String) -> String {
        String(localized: "Could not merge the worktree — \(detail)")
    }

    /// The message that has the chat bring both versions together in its own worktree.
    static func combineRequest(_ info: SessionWorktreeInfo, files: [String]) -> String {
        String(localized: "Merge \(info.base) into your branch \(info.branch) here in the worktree and resolve the conflicts in \(files.formatted(.list(type: .and))). Keep what both sides intended, run the tests that cover these files, and commit the result.")
    }
}
