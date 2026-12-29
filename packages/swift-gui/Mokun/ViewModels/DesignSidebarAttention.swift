// DesignSidebarAttention.swift
// What the Design sidebar says about each design's chats, open or not: one
// chat runtime serves every design, so its `sessionActivity` and
// `unseenCompletions` cover them all and `listSessions` names the design each
// chat belongs to.

import Foundation

/// A design's (or a folder's) run mark: the most urgent status of its chats, and a finished run not looked at yet.
struct DesignRunMark: Equatable {
    var status: SessionRowStatus = .idle
    var isDone = false

    var isQuiet: Bool { status == .idle && !isDone }

    @MainActor static func rollUp(_ marks: [DesignRunMark]) -> DesignRunMark {
        DesignRunMark(status: DesignTabStore.rolledUp(marks.map(\.status)), isDone: marks.contains(where: \.isDone))
    }
}

enum DesignSidebarAttention {
    /// Marks by project id. `openSessionId` is on screen, so its finished run counts as seen.
    @MainActor static func marks(
        sessions: [SessionSummary], activity: [String: SessionActivity], unseen: Set<String>, openSessionId: String?
    ) -> [String: DesignRunMark] {
        sessions.reduce(into: [:]) { result, session in
            guard let projectId = session.projectId else { return }
            let status = SessionRowStatus(activity[session.id])
            let done = status == .idle && unseen.contains(session.id) && session.id != openSessionId
            let mark = DesignRunMark(status: status, isDone: done)
            result[projectId] = DesignRunMark.rollUp([result[projectId] ?? DesignRunMark(), mark])
        }
    }

    /// Changes whenever the list has to be read again: a chat started or settled, or finished unseen.
    static func reloadKey(activity: [String: SessionActivity], unseen: Set<String>) -> String {
        let rows = activity.map { "\($0.key)=\($0.value.status.rawValue)" }.sorted()
        return (rows + unseen.sorted()).joined(separator: ",")
    }
}
