import Foundation

/// A parked ask that was answered or replaced before this answer arrived.
enum AgentAskError: LocalizedError {
    case stale
    /// An allow needs the id of the ask the user saw; without it the runtime would approve whichever ask is pending.
    case missingAskId

    /// The runtime's `error` for an answer whose `askId` is not the current ask.
    static let staleAskCode = "stale_ask"

    var errorDescription: String? {
        switch self {
        case .stale:
            return String(localized: "This request was already answered or has changed. Open the run to see what it asks now.")
        case .missingAskId:
            return String(localized: "This request cannot be allowed from here. Open the run to answer it.")
        }
    }

    /// The check before the call: an allow without an ask id is never sent.
    static func requireAskId(allowed: Bool, askId: String?) throws {
        if allowed, askId?.isEmpty != false { throw AgentAskError.missingAskId }
    }

    /// Throws the refusal in a `resolvePermission` result; returns when the answer was applied.
    static func validate(_ result: [String: Any]?) throws {
        // Older and newer runtimes put the cause in `error`, `reason` or both.
        if [result?["error"], result?["reason"]].contains(where: { ($0 as? String) == AgentAskError.staleAskCode }) {
            throw AgentAskError.stale
        }
        if (result?["success"] as? Bool) != true {
            throw APIError.serverError(String(localized: "The run no longer waits for an answer."))
        }
    }
}

/// The answers to a run that waits for the user. The Agents page, the
/// menu bar and the notification buttons all answer through this one code.
@MainActor
enum AgentWaitingAnswer {
    /// The runtime's `error` for an answer whose `askId` is not the current ask.
    static let staleAskCode = AgentAskError.staleAskCode

    enum Choice {
        /// Allow this one call.
        case once
        /// Allow it and add the rule to the agent's grants.
        case always
        /// Deny the ask and end the run.
        case end
        /// A dry run's question about an MCP tool: do not run it, the run goes on with the call simulated.
        case skip
    }

    /// Answers on their way, across every surface (background model, menu bar, Agents page): a second tap on the same ask does nothing.
    private static var inFlight: Set<String> = []

    private static func key(_ item: AgentsStatus.Waiting, askId: String?) -> String {
        "\(item.sessionId)|\(askId ?? item.askId ?? "")"
    }

    static func isAnswering(_ item: AgentsStatus.Waiting) -> Bool {
        inFlight.contains(key(item, askId: nil))
    }

    static func canAlwaysAllow(_ item: AgentsStatus.Waiting) -> Bool {
        item.canRemember
    }

    /// The scope the agent's grants live in; nil when the agent is not listed (a guess would grant in the wrong place).
    /// A list that names its agents' projects only counts for the waiting run's own project.
    static func grantScope(for item: AgentsStatus.Waiting, agents: [AgentSummary]) -> AgentScope? {
        agents.first {
            $0.name.caseInsensitiveCompare(item.agent) == .orderedSame
                && ($0.projectId.map { $0 == item.projectId } ?? true)
        }?.writeScope
    }

    /// The scope from the known list, else the waiting run's own project's list (it may be another project's
    /// or an imported agent's); nil when neither names the agent.
    static func resolveScope(for item: AgentsStatus.Waiting, known: [AgentSummary], api: AgentActionsAPI) async -> AgentScope? {
        if let scope = grantScope(for: item, agents: known) { return scope }
        guard let fresh = try? await api.listAgents(projectId: item.projectId.nilIfEmpty) else { return nil }
        return grantScope(for: item, agents: fresh)
    }

    /// `askId` defaults to the status entry's; a notification passes the one it was posted for.
    static func perform(_ choice: Choice, item: AgentsStatus.Waiting, askId: String? = nil, scope: AgentScope?, api: AgentActionsAPI) async throws {
        let ask = askId ?? item.askId
        let inFlightKey = key(item, askId: ask)
        guard inFlight.insert(inFlightKey).inserted else { return }
        defer { inFlight.remove(inFlightKey) }
        switch choice {
        case .once:
            try await api.answerAgentPermission(sessionId: item.sessionId, askId: ask, allowed: true)
        case .always:
            guard let rule = item.rememberRule, !rule.isEmpty else {
                throw APIError.serverError(String(localized: "There is no rule to remember for this request."))
            }
            guard let scope else {
                throw APIError.serverError(String(localized: "Could not find where this automation's permissions are stored, so nothing was remembered."))
            }
            try await api.addAgentGrant(name: item.agent, scope: scope, projectId: item.projectId, rule: rule)
            try await api.answerAgentPermission(sessionId: item.sessionId, askId: ask, allowed: true)
        case .end:
            await deny(item, askId: ask, api: api)
            try await api.endAgentRun(sessionId: item.sessionId)
        case .skip:
            try await api.answerAgentPermission(sessionId: item.sessionId, askId: ask, allowed: false)
        }
    }

    /// Ending a run first denies its parked ask; the ask may already be gone or replaced.
    private static func deny(_ item: AgentsStatus.Waiting, askId: String?, api: AgentActionsAPI) async {
        do {
            try await api.answerAgentPermission(sessionId: item.sessionId, askId: askId, allowed: false)
        } catch {
            // The run may have stopped waiting meanwhile; ending it still applies.
        }
    }
}
