import Foundation
import UserNotifications

// Which state changes the phone turns into a local notification. Pure: the
// decision follows `contracts/notification-levels.json` (the Mac and Tauri
// apply the same table); `CompanionNotifier` only posts what this returns.
// The phone notifies while its connection to the Mac is open — there is no
// push service behind it.

enum CompanionNotificationLevel: String {
    case off, important, all

    /// The runtime setting `notificationLevel`; unknown or missing reads as `all`.
    init(setting: String?) {
        self = CompanionNotificationLevel(rawValue: setting ?? "") ?? .all
    }
}

enum CompanionNotificationEvent: String {
    case needsYou = "needs_you"
    case runFailed = "run_failed"
    case runCompleted = "run_completed"

    var isImportant: Bool { self != .runCompleted }
}

struct CompanionNotice: Equatable {
    let id: String
    let title: String
    let body: String
    /// The chat a tap opens.
    let sessionId: String?
}

/// What the notification decision reads of one live chat.
struct CompanionChatRow: Equatable {
    var generating = false
    var outcome: String?
    var phase = "idle"
    var error: String?
    var pendingPermission = false
    var pendingUserInput = false

    init() {}

    init(_ activity: CompanionSessionActivity) {
        generating = activity.generating
        outcome = activity.outcome
        phase = activity.phase
        error = activity.error
        pendingPermission = activity.pendingPermission
        pendingUserInput = activity.pendingUserInput
    }
}

struct CompanionNotificationSnapshot: Equatable {
    var chats: [String: CompanionChatRow] = [:]
    var waiting: [CompanionAgentWaiting] = []

    init() {}

    init(state: CompanionState) {
        chats = (state.sessionActivity ?? [:]).mapValues(CompanionChatRow.init)
        waiting = state.agentsStatus?.waiting ?? []
    }
}

enum CompanionNotificationPlanner {
    static let bodyLimit = 180

    /// Only an undetermined status can still be asked; every other answer stays the user's.
    static func shouldAskPermission(_ status: UNAuthorizationStatus) -> Bool { status == .notDetermined }

    /// Nothing for the chat on screen while the app is in front; the level filters the rest.
    static func shouldPost(
        _ event: CompanionNotificationEvent, level: CompanionNotificationLevel,
        appIsActive: Bool, sessionFocused: Bool
    ) -> Bool {
        switch level {
        case .off: return false
        case .important where !event.isImportant: return false
        default: return !(appIsActive && sessionFocused)
        }
    }

    static func waitingIdentifier(_ sessionId: String) -> String { "mokun.agent.waiting.\(sessionId)" }
    static func askIdentifier(_ sessionId: String, _ kind: String) -> String { "mokun.chat.\(sessionId).\(kind)" }
    static func runIdentifier(_ sessionId: String) -> String { "mokun.run.\(sessionId)" }

    static func truncate(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count > bodyLimit else { return trimmed }
        return String(trimmed.prefix(bodyLimit - 1)) + "…"
    }

    /// The event a settled chat row stands for. A row that went away was released idle.
    static func runEndEvent(_ row: CompanionChatRow?) -> CompanionNotificationEvent? {
        guard let row else { return .runCompleted }
        switch row.outcome ?? (row.phase == "failed" ? "failed" : "completed") {
        case "cancelled": return nil
        case "completed": return .runCompleted
        default: return .runFailed
        }
    }

    /// Run chats of agents: those the session list marks with an `origin` (known the moment the chat exists,
    /// quiet and `never` runs included) plus those the results inbox listed.
    static func runChatIds(sessions: [SessionSummary], inbox: Set<String>) -> Set<String> {
        inbox.union(sessions.filter { $0.origin?.isRun == true }.map(\.id))
    }

    struct Plan: Equatable {
        var post: [CompanionNotice] = []
        /// Identifiers of notifications whose ask is answered or gone.
        var clear: [String] = []
    }

    /// State change → notices. `agentSessionIds` are run chats of agents: their
    /// asks come from `agentsStatus.waiting` and their ends from the results
    /// inbox (`agentRunNotices`), so the chat rows skip them.
    static func plan(
        previous: CompanionNotificationSnapshot, next: CompanionNotificationSnapshot,
        agentSessionIds: Set<String>, level: CompanionNotificationLevel, appIsActive: Bool,
        displayedSessionId: String?, titleOf: (String) -> String?
    ) -> Plan {
        var plan = Plan()
        func allowed(_ event: CompanionNotificationEvent, _ id: String) -> Bool {
            shouldPost(event, level: level, appIsActive: appIsActive, sessionFocused: id == displayedSessionId)
        }
        func title(_ id: String) -> String? {
            titleOf(id)?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        }
        let nextWaiting = Set(next.waiting.map(\.sessionId))
        for old in previous.waiting where !nextWaiting.contains(old.sessionId) {
            plan.clear.append(waitingIdentifier(old.sessionId))
        }
        let previousWaiting = Set(previous.waiting.map(\.sessionId))
        for item in next.waiting where !previousWaiting.contains(item.sessionId) {
            guard allowed(.needsYou, item.sessionId) else { continue }
            let what = item.askLabel ?? String(localized: "Permission")
            plan.post.append(CompanionNotice(
                id: waitingIdentifier(item.sessionId),
                title: String(localized: "Mokun needs you"),
                body: truncate("\(item.title) · \(what)"),
                sessionId: item.sessionId
            ))
        }
        for id in next.chats.keys.sorted() where !agentSessionIds.contains(id) && !nextWaiting.contains(id) {
            let old = previous.chats[id] ?? CompanionChatRow()
            let now = next.chats[id] ?? CompanionChatRow()
            if old.pendingPermission && !now.pendingPermission { plan.clear.append(askIdentifier(id, "permission")) }
            if old.pendingUserInput && !now.pendingUserInput { plan.clear.append(askIdentifier(id, "input")) }
            if now.pendingPermission && !old.pendingPermission && allowed(.needsYou, id) {
                plan.post.append(CompanionNotice(
                    id: askIdentifier(id, "permission"),
                    title: String(localized: "Mokun needs you"),
                    body: truncate(title(id).map { String(localized: "\($0) needs approval") }
                        ?? String(localized: "Another chat is waiting for your approval")),
                    sessionId: id
                ))
            }
            if now.pendingUserInput && !old.pendingUserInput && allowed(.needsYou, id) {
                plan.post.append(CompanionNotice(
                    id: askIdentifier(id, "input"),
                    title: String(localized: "Mokun needs you"),
                    body: truncate(title(id).map { String(localized: "\($0) is waiting for your answer") }
                        ?? String(localized: "Another chat is waiting for your answer")),
                    sessionId: id
                ))
            }
        }
        for id in previous.chats.keys.sorted() where !agentSessionIds.contains(id) {
            guard previous.chats[id]?.generating == true, next.chats[id]?.generating != true else { continue }
            let row = next.chats[id]
            guard let event = runEndEvent(row), allowed(event, id) else { continue }
            let body: String
            if event == .runCompleted {
                body = String(localized: "Response ready.")
            } else if row?.outcome == "blocked" {
                body = String(localized: "Stopped before finishing — open the chat to continue.")
            } else {
                body = truncate(row?.error?.nilIfEmpty ?? String(localized: "The run failed."))
            }
            plan.post.append(CompanionNotice(
                id: runIdentifier(id), title: title(id) ?? "Mokun", body: body, sessionId: id))
        }
        return plan
    }

    /// The event an ended agent run announces. The runtime's `notifies` decides; for a Mac that does not send
    /// it, a failed or blocked run always notifies and a finished one unless it is quiet or its agent says `never`.
    static func agentRunEvent(_ run: CompanionAgentInboxRun) -> CompanionNotificationEvent? {
        if let notifies = run.notifies {
            guard notifies else { return nil }
            return run.status == "completed" ? .runCompleted : .runFailed
        }
        guard !run.quiet else { return nil }
        switch run.status {
        case "failed", "blocked": return .runFailed
        case "completed": return run.notifyMode == "never" ? nil : .runCompleted
        default: return nil
        }
    }

    /// Agent runs that ended since `since` (epoch ms) and were not announced yet.
    static func agentRunNotices(
        runs: [CompanionAgentInboxRun], notified: Set<String>, since: Double,
        level: CompanionNotificationLevel, appIsActive: Bool, displayedSessionId: String?
    ) -> [CompanionNotice] {
        var notices: [CompanionNotice] = []
        for run in runs where !notified.contains(run.sessionId) {
            guard let endedAt = run.endedAt, endedAt >= since, let event = agentRunEvent(run) else { continue }
            guard shouldPost(event, level: level, appIsActive: appIsActive,
                             sessionFocused: run.sessionId == displayedSessionId) else { continue }
            let title = run.title.isEmpty ? run.agent : run.title
            let body = event == .runCompleted
                ? String(localized: "Response ready.")
                : truncate(run.reasonText?.nilIfEmpty ?? String(localized: "The run failed."))
            notices.append(CompanionNotice(
                id: runIdentifier(run.sessionId), title: title, body: body,
                sessionId: run.hasChat ? run.sessionId : nil))
        }
        return notices
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
