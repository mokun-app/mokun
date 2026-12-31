import Foundation

extension MokunUserNotification {
    static func pullRequestIdentifier(_ sessionId: String) -> String {
        "mokun.pullRequest.\(sessionId)"
    }

    /// A pull request a chat looks after is ready to merge, or a check of it needs the user.
    static func pullRequestActions(
        previous: Snapshot,
        next: Snapshot,
        allowed: (Event, Bool) -> Bool,
        titleOf: (String) -> String?
    ) -> [Action] {
        next.runs.keys.sorted().compactMap { id in
            guard let waits = next.runs[id]?.pullRequest, waits.id != previous.runs[id]?.pullRequest?.id,
                  allowed(.needsYou, id == next.sessionId)
            else { return nil }
            let body = waits.news == "ready"
                ? String(localized: "#\(waits.number) is ready to merge.")
                : String(localized: "#\(waits.number) needs you. Failed again after a fix: \(waits.checks ?? "")")
            return .post(id: pullRequestIdentifier(id), title: titleOf(id) ?? "Mokun", body: truncateBody(body), sessionId: id)
        }
    }
}
