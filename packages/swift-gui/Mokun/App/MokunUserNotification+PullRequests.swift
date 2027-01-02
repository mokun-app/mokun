import Foundation

extension MokunUserNotification {
    static func pullRequestIdentifier(_ sessionId: String) -> String {
        "mokun.pullRequest.\(sessionId)"
    }

    /// A pull request a chat looks after is ready to merge, or something about it needs the user.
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
            return .post(
                id: pullRequestIdentifier(id), title: titleOf(id) ?? "Mokun",
                body: truncateBody(pullRequestBody(waits)), sessionId: id
            )
        }
    }

    private static func pullRequestBody(_ waits: SessionActivity.PullRequestWaits) -> String {
        switch waits.news {
        case "ready": String(localized: "#\(waits.number) is ready to merge.")
        case "conflict": String(localized: "#\(waits.number) needs you. It conflicts with its base branch.")
        default: String(localized: "#\(waits.number) needs you. Failed again after a fix: \(waits.checks ?? "")")
        }
    }
}
