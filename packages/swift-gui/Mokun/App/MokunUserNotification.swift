import AppKit
import Foundation
import SwiftUI
import UserNotifications

/// OS notifications for every live chat (`sessionActivity`): the chat needs
/// you (permission / question), a run failed or stopped before finishing, a
/// run finished. `AppSettings.notificationLevel` (off / important / all) and
/// focus decide what posts — `contracts/notification-levels.json`, shared with
/// Tauri `domain/attention-notifications.ts`. Activating one focuses the chat
/// it is about. Routing is pure so tests never touch `UNUserNotificationCenter`.
enum MokunUserNotification {
    static let hitlCategoryId = "mokun.hitl"
    /// A waiting agent run: the buttons answer it from the notification.
    static let agentWaitingCategoryId = "mokun.agent.waiting"
    /// The same without "Always allow": the notification cannot say what that rule would allow.
    static let agentWaitingOnceCategoryId = "mokun.agent.waiting.once"
    /// A dry run's question about an MCP tool: "Run for real" or "Skip", nothing to remember.
    static let agentWaitingDryRunCategoryId = "mokun.agent.waiting.dryrun"
    static let agentOnceActionId = "mokun.agent.once"
    static let agentAlwaysActionId = "mokun.agent.always"
    static let agentEndActionId = "mokun.agent.end"
    static let agentSkipActionId = "mokun.agent.skip"
    static let sessionIdKey = "sessionId"
    static let askIdKey = "askId"
    static let agentNameKey = "agentName"
    static let agentProjectKey = "agentProjectId"
    private static let bodyLimit = 180

    enum Level: String, CaseIterable {
        case off, important, all
        static let defaultLevel = Level.all

        /// The runtime setting; unknown or missing values read as the default.
        init(setting: String?) {
            self = Level(rawValue: setting ?? "") ?? .defaultLevel
        }
    }

    enum Event: String {
        case needsYou = "needs_you"
        case runFailed = "run_failed"
        case runCompleted = "run_completed"

        var isImportant: Bool { self != .runCompleted }
    }

    /// The contract's one decision: nothing for the chat on screen while the
    /// app is frontmost; the level filters the rest.
    static func shouldPost(_ event: Event, level: Level, appIsActive: Bool, sessionFocused: Bool) -> Bool {
        switch level {
        case .off: return false
        case .important where !event.isImportant: return false
        default: return !(appIsActive && sessionFocused)
        }
    }

    /// The event a settled `sessionActivity` row stands for. A row that went
    /// away was released idle — failed and blocked chats stay live until seen.
    static func runEndEvent(_ row: RunActivity?) -> Event? {
        guard let row else { return .runCompleted }
        switch row.outcome ?? (row.phase == "failed" ? "failed" : "completed") {
        case "cancelled": return nil
        case "completed": return .runCompleted
        default: return .runFailed
        }
    }

    struct Snapshot: Equatable {
        var permissionId: String?
        var permissionTitle: String?
        var userInputId: String?
        var userInputQuestion: String?
        var sessionId: String?
        /// Other live chats parked on an ask. Only flags: the ask itself lives
        /// in that chat's state, which streams once it is focused.
        var backgroundAsks: [String: BackgroundAsk] = [:]
        /// Every live chat's run (the focused one included).
        var runs: [String: RunActivity] = [:]

        static let empty = Snapshot()

        /// `liveChats` is the live chats' map; the focused state carries the same one.
        /// `waiting` is the chat runtime's own list of agent runs parked on an ask: in Code mode the live chats are
        /// the code runtime's, so these are the only source of an agent's ask.
        static func from(
            state: AgentState?, liveChats: [String: SessionActivity]? = nil, agentAsks: [String: String] = [:],
            waiting: [AgentsStatus.Waiting] = []
        ) -> Snapshot {
            var background: [String: BackgroundAsk] = [:]
            var runs: [String: RunActivity] = [:]
            for (id, activity) in liveChats ?? state?.sessionActivity ?? [:] {
                runs[id] = RunActivity(
                    generating: activity.generating,
                    phase: activity.phase,
                    outcome: activity.outcome,
                    error: activity.error,
                    pullRequest: activity.pullRequest
                )
                guard id != state?.sessionId else { continue }
                let ask = BackgroundAsk(
                    permission: activity.pendingPermission,
                    userInput: activity.pendingUserInput,
                    askId: agentAsks[id]
                )
                if ask.permission || ask.userInput { background[id] = ask }
            }
            for item in waiting where item.sessionId != state?.sessionId {
                var ask = background[item.sessionId] ?? BackgroundAsk(permission: true, askId: item.askId, agentRun: true)
                // Without a label or a reason the status text would be the bare tool name.
                ask.detail = item.toolLabel?.nilIfEmpty ?? item.reason?.nilIfEmpty == nil ? nil : item.askText
                ask.canRemember = item.canRemember
                ask.dryRun = item.dryRun != nil
                background[item.sessionId] = ask
            }
            return Snapshot(
                permissionId: state?.pendingPermission?.toolCallId,
                permissionTitle: state?.pendingPermission?.presentation?.title,
                userInputId: state?.pendingUserInput?.id,
                userInputQuestion: state?.pendingUserInput?.question,
                sessionId: state?.sessionId,
                backgroundAsks: background,
                runs: runs
            )
        }

        /// Losing focus re-posts only the focused chat's waiting prompt: the
        /// background asks and run ends already posted while it was frontmost.
        var withoutFocusedAsks: Snapshot {
            var copy = self
            copy.permissionId = nil
            copy.userInputId = nil
            return copy
        }
    }

    struct BackgroundAsk: Equatable {
        var permission = false
        var userInput = false
        /// The agent run's pending ask (tool call id); a notification button answers that ask only.
        var askId: String?
        /// Known to be an agent run (it came from the agents status), whatever the loaded sessions say.
        var agentRun = false
        /// What the run asks for, in the runtime's words (`AgentsStatus.Waiting.askText`); nil when the status has none.
        var detail: String?
        /// The status carries a rule "Always allow" would add.
        var canRemember = false
        /// A dry run waits on an MCP tool: the buttons are "Run for real" and "Skip".
        var dryRun = false
    }

    struct RunActivity: Equatable {
        var generating = false
        var phase = "idle"
        var outcome: String?
        var error: String?
        var pullRequest: SessionActivity.PullRequestWaits?
    }

    enum Action: Equatable {
        case post(id: String, title: String, body: String, sessionId: String?)
        /// A `post` for a waiting agent run: same content, with the answer buttons.
        /// `offersAlways`: the body names what is asked and there is a rule to remember, so "Always allow" is among the buttons.
        /// `dryRun`: the buttons are "Run for real" and "Skip" instead.
        case postAgentWaiting(id: String, title: String, body: String, sessionId: String, askId: String? = nil, offersAlways: Bool = false, dryRun: Bool = false)
        /// A run that never started has no chat: the notification opens its automation instead.
        case postAgentBlocked(id: String, title: String, body: String, agent: String, projectId: String)
        case clear(ids: [String])
    }

    static func permissionIdentifier(_ toolCallId: String) -> String {
        "mokun.hitl.permission.\(toolCallId)"
    }

    static func userInputIdentifier(_ inputId: String) -> String {
        "mokun.hitl.input.\(inputId)"
    }

    static func backgroundPermissionIdentifier(_ sessionId: String) -> String {
        "mokun.hitl.session.\(sessionId).permission"
    }

    static func backgroundUserInputIdentifier(_ sessionId: String) -> String {
        "mokun.hitl.session.\(sessionId).input"
    }

    static func runIdentifier(_ sessionId: String) -> String {
        "mokun.run.\(sessionId)"
    }

    static func truncateBody(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.count > bodyLimit else { return trimmed }
        return String(trimmed.prefix(bodyLimit - 1)) + "…"
    }

    /// State patch → notify or clear. Never auto-allow / auto-deny.
    static func actions(
        previous: Snapshot,
        next: Snapshot,
        appIsActive: Bool,
        level: Level = .defaultLevel,
        titleOf: (String) -> String? = { _ in nil },
        originOf: (String) -> SessionRunOrigin? = { _ in nil }
    ) -> [Action] {
        var result: [Action] = []
        var clearIds: [String] = []

        if let old = previous.permissionId, old != next.permissionId {
            clearIds.append(permissionIdentifier(old))
        }
        if let old = previous.userInputId, old != next.userInputId {
            clearIds.append(userInputIdentifier(old))
        }
        for id in previous.backgroundAsks.keys.sorted() {
            let old = previous.backgroundAsks[id] ?? BackgroundAsk()
            let now = next.backgroundAsks[id] ?? BackgroundAsk()
            if old.permission && !now.permission { clearIds.append(backgroundPermissionIdentifier(id)) }
            if old.userInput && !now.userInput { clearIds.append(backgroundUserInputIdentifier(id)) }
        }
        if !clearIds.isEmpty {
            result.append(.clear(ids: clearIds))
        }

        func allowed(_ event: Event, focused: Bool) -> Bool {
            shouldPost(event, level: level, appIsActive: appIsActive, sessionFocused: focused)
        }
        func chatTitle(_ id: String) -> String? {
            titleOf(id)?.trimmingCharacters(in: .whitespacesAndNewlines).nilIfEmpty
        }

        if allowed(.needsYou, focused: true),
           next.permissionId != previous.permissionId, let id = next.permissionId {
            let ask = next.permissionTitle?.nilIfEmpty ?? String(localized: "Permission", comment: "Notification body when the tool needing approval is unknown")
            result.append(
                .post(
                    id: permissionIdentifier(id),
                    title: String(localized: "Mokun needs you"),
                    body: truncateBody(ask),
                    sessionId: next.sessionId
                )
            )
        }
        if allowed(.needsYou, focused: true),
           next.userInputId != previous.userInputId, let id = next.userInputId {
            let question = next.userInputQuestion?.nilIfEmpty ?? String(localized: "Waiting for your answer")
            result.append(
                .post(
                    id: userInputIdentifier(id),
                    title: String(localized: "Mokun needs you"),
                    body: truncateBody(question),
                    sessionId: next.sessionId
                )
            )
        }
        for id in next.backgroundAsks.keys.sorted() where allowed(.needsYou, focused: false) {
            let old = previous.backgroundAsks[id] ?? BackgroundAsk()
            let now = next.backgroundAsks[id] ?? BackgroundAsk()
            let title = chatTitle(id)
            if now.permission && (!old.permission || (now.askId != nil && now.askId != old.askId)) {
                let identifier = backgroundPermissionIdentifier(id)
                let heading = String(localized: "Mokun needs you")
                let body = truncateBody(permissionBody(title: title, detail: now.detail))
                result.append(originOf(id) == nil && !now.agentRun
                    ? .post(id: identifier, title: heading, body: body, sessionId: id)
                    : .postAgentWaiting(
                        id: identifier, title: heading, body: body, sessionId: id, askId: now.askId,
                        offersAlways: now.detail != nil && now.canRemember, dryRun: now.dryRun
                    ))
            }
            if now.userInput && !old.userInput {
                result.append(.post(
                    id: backgroundUserInputIdentifier(id),
                    title: String(localized: "Mokun needs you"),
                    body: truncateBody(title.map { String(localized: "\($0) is waiting for your answer") } ?? String(localized: "Another chat is waiting for your answer")),
                    sessionId: id
                ))
            }
        }
        result += runEndActions(
            previous: previous, next: next, allowed: allowed, titleOf: chatTitle,
            isAgentRun: { id in originOf(id) != nil }
        )
        result += pullRequestActions(previous: previous, next: next, allowed: allowed, titleOf: chatTitle)
        return result
    }

    private static func permissionBody(title: String?, detail: String?) -> String {
        switch (title, detail) {
        case (let title?, let detail?): return String(localized: "\(title) needs approval — \(detail)")
        case (nil, let detail?): return detail
        case (let title?, nil): return String(localized: "\(title) needs approval")
        case (nil, nil): return String(localized: "Another chat is waiting for your approval")
        }
    }

    /// The generating → done edge of every live chat (focus moving between
    /// chats is not an edge — each row keeps its own flag). An agent run's end
    /// comes from the chat runtime's `recentEnds` (`agentRunEndActions`), whichever
    /// runtime is in front.
    private static func runEndActions(
        previous: Snapshot,
        next: Snapshot,
        allowed: (Event, Bool) -> Bool,
        titleOf: (String) -> String?,
        isAgentRun: (String) -> Bool
    ) -> [Action] {
        var result: [Action] = []
        for id in previous.runs.keys.sorted() {
            guard previous.runs[id]?.generating == true, next.runs[id]?.generating != true else { continue }
            let row = next.runs[id]
            guard !isAgentRun(id), let event = runEndEvent(row), allowed(event, id == next.sessionId) else { continue }
            let body: String
            if event == .runCompleted {
                body = String(localized: "Response ready.")
            } else if row?.outcome == "blocked" {
                body = String(localized: "Stopped before finishing — open the chat to continue.")
            } else {
                body = truncateBody(row?.error?.nilIfEmpty ?? String(localized: "The run failed."))
            }
            result.append(.post(id: runIdentifier(id), title: titleOf(id) ?? "Mokun", body: body, sessionId: id))
        }
        return result
    }

    /// The answer a notification button stands for; nil for a tap on the notification itself.
    static func agentChoice(forAction identifier: String) -> AgentWaitingAnswer.Choice? {
        switch identifier {
        case agentOnceActionId: return .once
        case agentAlwaysActionId: return .always
        case agentEndActionId: return .end
        case agentSkipActionId: return .skip
        default: return nil
        }
    }

    @MainActor
    static func focusSession(
        _ sessionId: String?,
        appState: MokunAppState?,
        apiService: MokunAPIService?
    ) async {
        NSApp.activate(ignoringOtherApps: true)
        appState?.dismissModal()
        guard let sessionId, !sessionId.isEmpty, let apiService else { return }
        appState?.selectedSessionId = sessionId
        if apiService.currentState?.sessionId != sessionId {
            _ = try? await apiService.switchSession(id: sessionId)
        }
    }
}
