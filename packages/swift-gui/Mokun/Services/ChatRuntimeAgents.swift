import MokunGUIKit
import Foundation

/// The agent actions of the menu bar and of notification buttons, sent to the chat runtime. Agent runs live
/// there; in Code mode the app's `MokunAPIService` talks to a code runtime that knows none of them.
@MainActor
final class ChatRuntimeAgents: AgentLinkAPI {
    /// Waits for runs to be admitted, not for them to finish. @provenance design: the runtime answers a start after its preflight.
    private static let callTimeout: TimeInterval = 30

    private let port: Int
    private let token: String
    private let transport: (URLRequest) async throws -> Data
    /// The chat runtime's own status entries: where a listing that names no project places a linked agent.
    private let statusAgents: [AgentsStatus.Entry]

    init(
        port: Int, token: String, statusAgents: [AgentsStatus.Entry] = [],
        transport: @escaping (URLRequest) async throws -> Data = { try await URLSession.shared.data(for: $0).0 }
    ) {
        self.port = port
        self.token = token
        self.statusAgents = statusAgents
        self.transport = transport
    }

    func listAgents(projectId: String?) async throws -> [AgentSummary] {
        try await list(projectId: projectId).agents
    }

    private func list(projectId: String?) async throws -> AgentListResult {
        var params: [String: Any] = ["locale": UiLocaleHeader.value()]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        return try IpcJSON.decode(try await call("listAgents", params))
    }

    func resolveAgentLink(name: String, projectId: String?) async -> AgentLinkTarget? {
        guard let result = try? await list(projectId: projectId) else { return nil }
        return AgentLinkTarget.resolve(name: name, projectId: projectId, in: result, statusAgents: statusAgents)
    }

    func start(_ request: AgentRunRequest) async throws -> String {
        let raw = try await call("runAgent", request.params)
        guard let sessionId = raw["sessionId"] as? String else { throw APIError.decodingError }
        return sessionId
    }

    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String {
        try await start(AgentRunRequest(name: name, projectId: projectId, extraText: extraText, test: test))
    }

    func setAgentsPaused(_ paused: Bool) async throws {
        _ = try await call("setAgentsPaused", ["paused": paused])
    }

    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {
        var params: [String: Any] = ["name": name, "scope": scope.rawValue, "rule": rule]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        _ = try await call("addAgentGrant", params)
    }

    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {
        try AgentAskError.requireAskId(allowed: allowed, askId: askId)
        var params: [String: Any] = ["allowed": allowed]
        if let askId, !askId.isEmpty { params["toolCallId"] = askId }
        let result = try await call("resolvePermission", params, sessionId: sessionId, failing: false)
        try AgentAskError.validate(result)
    }

    func endAgentRun(sessionId: String) async throws {
        _ = try await call("cancel", [:], sessionId: sessionId, failing: false)
    }

    /// The `result` object of an action; an IPC `error` or (when `failing`) a `success: false` answer throws.
    private func call(_ method: String, _ params: [String: Any], sessionId: String? = nil, failing: Bool = true) async throws -> [String: Any] {
        guard let request = AgentStatusProbe.request(port: port, token: token, method: method, params: params, sessionId: sessionId, timeout: Self.callTimeout) else {
            throw APIError.invalidURL
        }
        let data = try await transport(request)
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else { throw APIError.decodingError }
        if let error = object["error"] as? [String: Any] {
            throw APIError.serverError(error["message"] as? String ?? String(localized: "The runtime refused."))
        }
        guard let result = object["result"] as? [String: Any] else { throw APIError.decodingError }
        if failing, (result["success"] as? Bool) == false {
            if let code = result["errorCode"] as? String {
                throw AgentCodedError(code: code, message: result["error"] as? String ?? String(localized: "The runtime refused."))
            }
            if let refusal = AgentRunRefusal(result: result), result["blocked"] != nil || method == "runAgent" { throw refusal }
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The runtime refused."))
        }
        return result
    }
}
