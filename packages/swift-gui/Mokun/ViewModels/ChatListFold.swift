import Foundation

/// The runs of one automation in one chat list (a project's, or the shared space's): they fold into one row.
struct AutomationRuns: Identifiable, Equatable {
    /// Unique across lists, so a fold keeps its state wherever it sits: `<scope>/<automation>`.
    let id: String
    /// The automation (`SessionRunOrigin.agent`).
    let name: String
    /// Newest run first.
    let sessions: [SessionSummary]

    var count: Int { sessions.count }
    var newest: SessionSummary { sessions[0] }

    func contains(_ sessionId: String?) -> Bool {
        guard let sessionId else { return false }
        return sessions.contains { $0.id == sessionId }
    }
}

/// What a folded row marks: the run that most needs the person, not the newest one.
struct AutomationFoldMark: Equatable {
    var status: SessionRowStatus = .idle
    /// A run finished in the background and was not opened since (only when no run is more urgent).
    var isDone = false
}

extension AutomationRuns {
    /// The most urgent run of the fold, from the runtime's `sessionActivity` and `unseenCompletions`: a run waiting
    /// on the person, then a failed one, a running one, a finished one nobody opened. Ties go to the newer run.
    /// The open chat's result is in view, so it never counts as unseen.
    func mark(
        activity: [String: SessionActivity],
        unseen: Set<String>,
        openSessionId: String?
    ) -> AutomationFoldMark {
        func rank(_ status: SessionRowStatus, isDone: Bool) -> Int {
            switch status {
            case .needsApproval, .needsInput: return 4
            case .failed: return 3
            case .running: return 2
            case .idle: return isDone ? 1 : 0
            }
        }
        var best = AutomationFoldMark()
        var bestRank = 0
        for run in sessions {
            let status = SessionRowStatus(activity[run.id])
            let isDone = unseen.contains(run.id) && run.id != openSessionId
            let candidate = rank(status, isDone: isDone)
            if candidate > bestRank {
                bestRank = candidate
                best = AutomationFoldMark(status: status, isDone: isDone)
            }
        }
        return best
    }
}

/// One row of a project's chat list in the Chat sidebar: a chat, or an automation's runs folded into one.
enum ChatListItem: Identifiable, Equatable {
    case chat(SessionSummary)
    case runs(AutomationRuns)

    var id: String {
        switch self {
        case .chat(let session): return session.id
        case .runs(let runs): return "runs:" + runs.id
        }
    }

    func contains(_ sessionId: String?) -> Bool {
        switch self {
        case .chat(let session): return session.id == sessionId
        case .runs(let runs): return runs.contains(sessionId)
        }
    }

    /// Chats the item stands for.
    var sessionCount: Int {
        switch self {
        case .chat: return 1
        case .runs(let runs): return runs.count
        }
    }
}

/// Folds the runs of one automation into one item, however far apart they sit in the list. A single run stays
/// a chat row. A fold takes the place of its first run in the list's order and holds every run newest first.
enum ChatListFold {
    /// `ordered` is the list in sidebar order; `scope` names the list (a project id, the shared space's id).
    static func items(_ ordered: [SessionSummary], scope: String) -> [ChatListItem] {
        items(of: ordered, within: ordered, scope: scope)
    }

    /// The items of `part` of a list whose full contents are `ordered`: a project home shows its chats in date
    /// groups, and an automation's fold belongs to the group of its first run while its other runs leave theirs.
    static func items(of part: [SessionSummary], within ordered: [SessionSummary], scope: String) -> [ChatListItem] {
        var runsByAutomation: [String: [SessionSummary]] = [:]
        for session in ordered {
            if let name = automation(of: session) { runsByAutomation[name, default: []].append(session) }
        }
        return part.compactMap { session in
            guard let name = automation(of: session), let runs = runsByAutomation[name], runs.count > 1 else {
                return .chat(session)
            }
            guard runs[0].id == session.id else { return nil }
            let newestFirst = runs.enumerated()
                .sorted { left, right in
                    left.element.recencyMillis != right.element.recencyMillis
                        ? left.element.recencyMillis > right.element.recencyMillis
                        : left.offset < right.offset
                }
                .map(\.element)
            return .runs(AutomationRuns(id: "\(scope)/\(name)", name: name, sessions: newestFirst))
        }
    }

    /// The automation a chat is a run of; nil for a chat the person started.
    static func automation(of session: SessionSummary) -> String? {
        session.origin?.agent.nilIfEmpty
    }
}

extension ChatProjectTree {
    /// The shared space's list ("Chats"), an automation's runs folded into one row.
    var sharedItems: [ChatListItem] {
        ChatListFold.items(shared, scope: ChatProject.sharedChatId)
    }
}
