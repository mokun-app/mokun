import Foundation
import Observation

/// What the runtime would lose if `discardSessionWorktree` went ahead: asked
/// about once per kind, then the request is resent with that kind's own flag.
enum SessionWorktreeDiscardRisk: Equatable {
    case uncommittedFiles(Int)
    case unmergedCommits(Int)
}

/// The losses the user has accepted so far; a flag is set only by its own
/// risk's confirm (`forceDirty` / `forceUnmerged` on the wire).
struct SessionWorktreeDiscardForce: Equatable {
    var dirty = false
    var unmerged = false

    func accepting(_ risk: SessionWorktreeDiscardRisk) -> SessionWorktreeDiscardForce {
        var next = self
        switch risk {
        case .uncommittedFiles: next.dirty = true
        case .unmergedCommits: next.unmerged = true
        }
        return next
    }
}

/// The runtime's answer to `discardSessionWorktree` (`ipc/protocol/sessions.ts`):
/// a refusal that needs the user's word is its own case, everything else the
/// runtime says is shown as it came.
enum SessionWorktreeDiscardOutcome: Equatable {
    case discarded(branch: String, branchDeleted: Bool, branchDeleteError: String?)
    case needsForce(SessionWorktreeDiscardRisk)
    case refused(code: String, message: String)

    init(wire result: [String: Any]) {
        if result["success"] as? Bool == true {
            self = .discarded(
                branch: result["branch"] as? String ?? "",
                branchDeleted: result["branchDeleted"] as? Bool ?? false,
                branchDeleteError: (result["branchDeleteError"] as? String)?.nilIfEmpty
            )
            return
        }
        let code = result["code"] as? String ?? ""
        switch code {
        case "worktree_dirty":
            self = .needsForce(.uncommittedFiles(Self.count(result["dirtyFiles"])))
        case "branch_unmerged":
            self = .needsForce(.unmergedCommits(Self.count(result["unmergedCommits"])))
        default:
            self = .refused(code: code, message: result["error"] as? String ?? "")
        }
    }

    private static func count(_ value: Any?) -> Int {
        max((value as? NSNumber)?.intValue ?? 0, 0)
    }
}

/// Who may be offered "Discard worktree": a chat that has its own worktree and
/// is not mid-run (the runtime refuses `session_running` too — the menu says why).
enum SessionWorktreeDiscardPolicy {
    static func isOffered(for session: SessionSummary) -> Bool {
        session.worktreePath?.nilIfEmpty != nil
    }

    /// The question before a chat is deleted. That removes no git work, so it says where a worktree stays.
    static func deleteMessage(for session: SessionSummary) -> String {
        let title = SessionListCatalog.displayTitle(for: session)
        return isOffered(for: session)
            ? String(localized: "\"\(title)\" will be permanently deleted. Its worktree and branch stay on your computer.")
            : String(localized: "\"\(title)\" will be permanently deleted.")
    }

    /// Why the item is disabled, and the runtime's `session_running` refusal in words.
    static var runningText: String { String(localized: "Stop the running turn first.") }

    static func isBusy(_ status: SessionRowStatus) -> Bool {
        switch status {
        case .running, .needsApproval, .needsInput: return true
        case .idle, .failed: return false
        }
    }
}

/// The sidebar row's discard flow: confirm, then (when the runtime says work
/// would be lost) one confirm per loss it names, each resending with that
/// loss's own flag. Presentation state only — the runtime removes the folder and unbinds the chat.
@MainActor
@Observable
final class SessionWorktreeDiscardModel {
    enum Prompt: Equatable {
        case confirm
        case force(SessionWorktreeDiscardRisk)
    }

    /// What the caller shows once a request settled.
    struct Report: Equatable {
        let message: String
        let isError: Bool
        let discarded: Bool
    }

    typealias Send = @MainActor (_ sessionId: String, _ deleteBranch: Bool, _ force: SessionWorktreeDiscardForce) async throws -> SessionWorktreeDiscardOutcome

    private(set) var candidate: SessionSummary?
    private(set) var prompt: Prompt?
    private(set) var isRunning = false
    /// Losses confirmed in this flow, and the one currently asked about. The
    /// alert's own dismissal clears `prompt` before the button's task runs, so
    /// the pending risk is kept apart from it; `begin` starts every flow clean.
    private var accepted = SessionWorktreeDiscardForce()
    private var pendingRisk: SessionWorktreeDiscardRisk?
    var deleteBranch = false

    var promptIsPresented: Bool {
        get { prompt != nil && candidate != nil }
        set { if !newValue { prompt = nil } }
    }

    func begin(_ session: SessionSummary) {
        guard SessionWorktreeDiscardPolicy.isOffered(for: session), !isRunning else { return }
        candidate = session
        deleteBranch = false
        accepted = SessionWorktreeDiscardForce()
        pendingRisk = nil
        prompt = .confirm
    }

    /// Answers the prompt shown last. A risk prompt adds its own flag to what
    /// was accepted before; the first confirm sends no flag.
    func submit(send: Send) async -> Report? {
        guard let candidate, !isRunning else { return nil }
        if let risk = pendingRisk {
            accepted = accepted.accepting(risk)
            pendingRisk = nil
        }
        prompt = nil
        isRunning = true
        defer { isRunning = false }
        let outcome: SessionWorktreeDiscardOutcome
        do {
            outcome = try await send(candidate.id, deleteBranch, accepted)
        } catch {
            accepted = SessionWorktreeDiscardForce()
            return Report(message: Self.failureText(error.localizedDescription), isError: true, discarded: false)
        }
        switch outcome {
        case .discarded(let branch, let branchDeleted, let branchDeleteError):
            self.candidate = nil
            accepted = SessionWorktreeDiscardForce()
            return Report(
                message: Self.successText(branch: branch, branchDeleted: branchDeleted, branchDeleteError: branchDeleteError),
                isError: branchDeleteError != nil,
                discarded: true
            )
        case .needsForce(let risk):
            pendingRisk = risk
            prompt = .force(risk)
            return nil
        case .refused(let code, let message):
            accepted = SessionWorktreeDiscardForce()
            let text = code == "session_running"
                ? SessionWorktreeDiscardPolicy.runningText
                : Self.failureText(message.isEmpty ? code : message)
            return Report(message: text, isError: true, discarded: false)
        }
    }

    static func failureText(_ detail: String) -> String {
        String(localized: "Could not discard the worktree — \(detail)")
    }

    static func successText(branch: String, branchDeleted: Bool, branchDeleteError: String?) -> String {
        if let branchDeleteError {
            return String(localized: "Worktree discarded, but the branch \(branch) could not be deleted — \(branchDeleteError)")
        }
        if branchDeleted {
            return String(localized: "Worktree discarded and branch \(branch) deleted. The chat continues in the project folder.")
        }
        return String(localized: "Worktree discarded. The chat continues in the project folder.")
    }
}
