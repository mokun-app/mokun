// App/MokunUserNotification+AgentRuns.swift
// Settled agent runs: what they post, which are new, and where a run without a chat leads.

import Foundation

extension MokunUserNotification {
    /// Settled agent runs the runtime says notify (`AgentsStatus.RunEnd.notifies`), under the global level.
    static func agentRunEndActions(
        _ ends: [AgentsStatus.RunEnd], level: Level, appIsActive: Bool, focusedSessionId: String?
    ) -> [Action] {
        ends.filter(\.notifies).compactMap { end in
            let event: Event = end.failed ? .runFailed : .runCompleted
            guard shouldPost(event, level: level, appIsActive: appIsActive, sessionFocused: end.sessionId == focusedSessionId) else { return nil }
            let id = runIdentifier(end.sessionId)
            let title = end.title.nilIfEmpty ?? "Mokun"
            if end.status == "blocked" {
                return .postAgentBlocked(id: id, title: title, body: String(localized: "The run could not be started."), agent: end.agent, projectId: end.projectId)
            }
            let body = end.status == "completed" ? String(localized: "Response ready.") : String(localized: "The run failed.")
            return .post(id: id, title: title, body: body, sessionId: end.sessionId)
        }
    }

    /// Which settled runs of the status were not seen yet (`sessionId` + `endedAt`). The first status only
    /// takes the baseline, so runs that ended before the app looked do not notify. Nothing is persisted.
    struct RunEndTracker: Equatable {
        private var seen: Set<String>?

        mutating func fresh(_ ends: [AgentsStatus.RunEnd]) -> [AgentsStatus.RunEnd] {
            let keys = ends.map { "\($0.sessionId)|\($0.endedAt)" }
            defer { seen = Set(keys) }
            guard let known = seen else { return [] }
            return zip(ends, keys).filter { !known.contains($0.1) }.map(\.0)
        }
    }

    /// The automation a tapped notification is about, for one that has no chat.
    static func blockedAgent(in userInfo: [AnyHashable: Any]) -> (name: String, projectId: String?)? {
        guard let name = (userInfo[agentNameKey] as? String)?.nilIfEmpty else { return nil }
        return (name, (userInfo[agentProjectKey] as? String)?.nilIfEmpty)
    }
}
