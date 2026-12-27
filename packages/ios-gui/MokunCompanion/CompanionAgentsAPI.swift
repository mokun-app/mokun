import Foundation

/// How a person answers a run that waits for permission.
enum CompanionWaitingChoice {
    /// Allow this one call.
    case once
    /// Deny the ask and end the run.
    case end
    /// A dry run's question about an MCP tool: do not run it; the run goes on with the call simulated.
    case skip
}

/// A refusal or transport failure, worded for the person (`nil` = done).
struct CompanionAgentsFailure: Equatable {
    let message: String
}

extension CompanionAPI {
    private func agentsReply<R: Decodable>(
        _ method: String, params: [String: Any], sessionId: String? = nil, as type: R.Type
    ) async -> R? {
        guard let reply = await rawAction(method, params: params, sessionId: sessionId) else { return nil }
        return try? JSONDecoder().decode(CompanionAgentsReply<R>.self, from: reply.data).result
    }

    func listAgents() async -> [CompanionAgentSummary]? {
        let result = await agentsReply("listAgents", params: [:], as: CompanionAgentListResult.self)
        guard result?.success == true else { return nil }
        return result?.agents
    }

    func listAgentInbox(filter: CompanionAgentInboxFilter, limit: Int = 50) async -> [CompanionAgentInboxRun]? {
        let result = await agentsReply(
            "listAgentInbox", params: ["filter": filter.rawValue, "limit": limit],
            as: CompanionAgentInboxResult.self)
        guard result?.success == true else { return nil }
        return result?.runs
    }

    struct SuccessResult: Decodable {
        let success: Bool?
        let error: String?
        /// Where a newer Mac puts the cause when it sends no `error`.
        let reason: String?
        /// The machine code of a refusal; an older Mac sends it as `error` too.
        let errorCode: String?
        let sessionId: String?
        /// A refused `runAgent`: the facts that stopped it.
        let problems: [CompanionAgentProblem]

        private enum CodingKeys: String, CodingKey { case success, error, reason, errorCode, sessionId, blocked }
        private enum BlockedKeys: String, CodingKey { case problems }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            success = try? c.decodeIfPresent(Bool.self, forKey: .success)
            error = try? c.decodeIfPresent(String.self, forKey: .error)
            reason = try? c.decodeIfPresent(String.self, forKey: .reason)
            errorCode = try? c.decodeIfPresent(String.self, forKey: .errorCode)
            sessionId = try? c.decodeIfPresent(String.self, forKey: .sessionId)
            let blocked = try? c.nestedContainer(keyedBy: BlockedKeys.self, forKey: .blocked)
            problems = blocked.flatMap {
                CompanionAgentsStatus.elements(CompanionAgentProblem.self, in: $0, .problems)
            } ?? []
        }
    }

    private func outcome(_ result: SuccessResult?) -> CompanionAgentsFailure? {
        guard let result else { return CompanionAgentsFailure(message: String(localized: "No answer from the \(HostKind.current.name).")) }
        if result.success == true { return nil }
        return CompanionAgentsFailure(message: Self.failureMessage(result))
    }

    nonisolated static func failureMessage(_ result: SuccessResult) -> String {
        let cause = result.error?.nilIfEmpty ?? result.reason?.nilIfEmpty
        // The Mac answers a replaced ask with a code; the person reads a sentence.
        if cause == "stale_ask" {
            return String(localized: "This request was already answered or has changed. Open the run to see what it asks now.")
        }
        if !result.problems.isEmpty { return CompanionAgentProblemText.sentences(result.problems) }
        // An older Mac repeats the code as `error`; a sentence beside the code is shown.
        if let code = result.errorCode, cause == nil || cause == code { return CompanionAgentProblemText.unknown }
        return cause ?? ""
    }

    /// Starts a run chat now; returns its chat id.
    func runAgent(_ agent: CompanionAgentSummary) async -> (sessionId: String?, failure: CompanionAgentsFailure?) {
        var params: [String: Any] = ["name": agent.name]
        let projectId = agent.projectId.isEmpty ? (state.agentsStatus?.entry(for: agent)?.projectId ?? "") : agent.projectId
        if !projectId.isEmpty { params["projectId"] = projectId }
        let result = await agentsReply("runAgent", params: params, as: SuccessResult.self)
        if let failure = outcome(result) { return (nil, failure) }
        await refreshState()
        return (result?.sessionId, nil)
    }

    func setAgentPaused(_ agent: CompanionAgentSummary, paused: Bool) async -> CompanionAgentsFailure? {
        guard let scope = agent.writeScope else { return nil }
        let result = await agentsReply(
            "setAgentPaused", params: ["name": agent.name, "scope": scope, "paused": paused],
            as: SuccessResult.self)
        await refreshState()
        return outcome(result)
    }

    func setAgentsPaused(_ paused: Bool) async -> CompanionAgentsFailure? {
        let result = await agentsReply("setAgentsPaused", params: ["paused": paused], as: SuccessResult.self)
        await refreshState()
        return outcome(result)
    }

    /// Answers a waiting run's ask in that run's chat — the phone's usual
    /// `resolvePermission` / `cancel`, named for the run rather than the focus.
    func answerWaiting(_ item: CompanionAgentWaiting, _ choice: CompanionWaitingChoice) async -> CompanionAgentsFailure? {
        var ask: [String: Any] = [:]
        if let askId = item.askId, !askId.isEmpty { ask["toolCallId"] = askId }
        switch choice {
        case .once:
            let result = await agentsReply(
                "resolvePermission", params: ask.merging(["allowed": true]) { $1 }, sessionId: item.sessionId,
                as: SuccessResult.self)
            await refreshState()
            return outcome(result)
        case .skip:
            let result = await agentsReply(
                "resolvePermission", params: ask.merging(["allowed": false]) { $1 }, sessionId: item.sessionId,
                as: SuccessResult.self)
            await refreshState()
            return outcome(result)
        case .end:
            // Deny first so the parked ask settles; it may already be gone.
            _ = await agentsReply(
                "resolvePermission", params: ask.merging(["allowed": false]) { $1 }, sessionId: item.sessionId,
                as: SuccessResult.self)
            let result = await agentsReply("cancel", params: [:], sessionId: item.sessionId, as: SuccessResult.self)
            await refreshState()
            return outcome(result)
        }
    }
}

extension SessionSummary {
    /// A run chat opened from the Agents page or a notification: the chat view
    /// loads the real title and messages itself.
    static func agentRun(id: String, title: String?) -> SessionSummary {
        SessionSummary(
            id: id, title: title, projectName: nil, messageCount: nil, updatedAt: nil,
            projectId: nil, workspaceRoot: nil, kind: "chat",
            projectIcon: nil, projectColor: nil, projectPinned: nil
        )
    }
}
