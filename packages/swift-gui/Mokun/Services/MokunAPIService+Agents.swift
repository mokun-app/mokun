import MokunGUIKit
import Foundation

/// A refusal that carries the runtime's `errorCode`; the client words the code, not the runtime's message.
struct AgentCodedError: LocalizedError, Equatable {
    /// This runtime does not own the agent's project: start it through the chat runtime.
    static let wrongRuntime = "wrong_runtime"
    /// `saveAgent`: the file changed since the editor loaded it.
    static let agentChanged = "agent_changed"
    /// `saveAgent` with `create`: the name is taken.
    static let agentExists = "agent_exists"

    let code: String
    let message: String

    var errorDescription: String? { message }
}

/// What the runtime checks before `saveAgent` writes (`create` / `expectedDigest`).
enum AgentSavePrecondition: Equatable, Sendable {
    /// Write without checking.
    case none
    /// A new agent: a file that already holds the name is refused.
    case create
    /// The file must still digest to what the editor loaded (`trustDigest`).
    case unchangedSince(digest: String)

    var params: [String: Any] {
        switch self {
        case .none: return [:]
        case .create: return ["create": true]
        case .unchangedSince(let digest): return ["expectedDigest": digest]
        }
    }
}

/// An unsaved form sent as the `definition` of a dry run; compared by value.
struct AgentDefinitionPayload: Equatable, @unchecked Sendable {
    let json: [String: Any]

    static func == (lhs: Self, rhs: Self) -> Bool {
        NSDictionary(dictionary: lhs.json).isEqual(to: rhs.json)
    }
}

/// One `runAgent` call: who starts, with what extra input, from where.
struct AgentRunRequest: Equatable, Sendable {
    var name: String
    var projectId: String?
    var extraText: String?
    /// A dry run the user watches (normal approvals, no grants).
    var test = false
    /// A watched run: write- and delete-class tools are simulated and listed; an MCP tool asks first.
    var dryRun = false
    /// Started from outside the app (a link, the command line): the run's origin says so.
    var external = false
    /// Attachment ids of the composer (attachment plane) for the run's first message.
    var attachments: [String] = []
    /// The chat the user started it from; the runtime saves a display-only "started" notice there.
    var fromSessionId: String?
    /// A dry run of an unsaved form: nothing is written and no trust is needed (`dryRun` only).
    var definition: AgentDefinitionPayload?
    /// With `definition`: the folder the form would be saved to.
    var scope: AgentScope?

    /// The `runAgent` params.
    var params: [String: Any] {
        var params: [String: Any] = ["name": name]
        if test { params["test"] = true }
        if dryRun { params["dryRun"] = true }
        if external { params["external"] = true }
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        if let extraText, !extraText.isEmpty { params["extraText"] = extraText }
        if !attachments.isEmpty { params["attachments"] = attachments }
        if let fromSessionId, !fromSessionId.isEmpty { params["fromSessionId"] = fromSessionId }
        if let definition { params["definition"] = definition.json }
        if let scope, definition != nil { params["scope"] = scope.rawValue }
        return params
    }
}

/// The calls the menu bar, the notification buttons and the waiting card make. Agent runs live in the
/// chat runtime, so a surface other than chat reaches them through `ChatRuntimeAgents`, not its own runtime.
@MainActor
protocol AgentActionsAPI: AnyObject {
    /// The agents of another project (a waiting run's, a link's); `nil` is the current one.
    func listAgents(projectId: String?) async throws -> [AgentSummary]
    /// Starts a run chat; returns its session id.
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String
    /// Pauses or resumes every agent trigger of the app.
    func setAgentsPaused(_ paused: Bool) async throws
    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws
    /// Answers the permission ask parked in a (possibly unfocused) run chat; `askId` names the ask the person saw.
    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws
    /// Ends a run chat's generation.
    func endAgentRun(sessionId: String) async throws
}

/// What a `mokun://` link needs: find the agent, start it. Agents live in the chat runtime, so the link
/// reaches them through `AgentsBackgroundModel.agentActions()`, whatever surface is active.
@MainActor
protocol AgentLinkAPI: AgentActionsAPI {
    /// The project the runtime resolves the agent in and the definition's digest; nil when it is not listed.
    func resolveAgentLink(name: String, projectId: String?) async -> AgentLinkTarget?
    /// Starts a run chat with attachments, an origin chat or an external origin; returns its session id.
    func start(_ request: AgentRunRequest) async throws -> String
}

/// Starts through `api`; when that runtime does not own the agent's project (`wrong_runtime`), the same request
/// goes to the chat runtime. Without one the person is told so.
@MainActor
enum AgentStartRouting {
    static func start(_ request: AgentRunRequest, on api: AgentLinkAPI, chatRuntime: (() -> AgentLinkAPI?)?) async throws -> String {
        do {
            return try await api.start(request)
        } catch let error as AgentCodedError where error.code == AgentCodedError.wrongRuntime {
            guard let chat = chatRuntime?(), chat !== api else {
                throw APIError.serverError(String(localized: "Chat is not running, so automations cannot be reached."))
            }
            return try await chat.start(request)
        }
    }
}

/// What the Agents view models need from the runtime. `MokunAPIService` is the
/// one conformer; tests pass a stub.
@MainActor
protocol AgentsAPI: AgentLinkAPI {
    func listAgents() async throws -> [AgentSummary]
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws
    /// Saves and reports the trust the runtime assigned to the written file. A refused precondition throws `AgentCodedError`.
    func saveAgentReportingTrust(scope: AgentScope, definition: [String: Any], precondition: AgentSavePrecondition) async throws -> AgentTrust
    /// The same, written to `home` (a project, none, or the project on screen). A refusal of the home throws `AgentCodedError`.
    func saveAgentReportingTrust(
        scope: AgentScope, home: AgentHomeParam, definition: [String: Any], precondition: AgentSavePrecondition
    ) async throws -> AgentTrust
    /// Every project's automations in one call (the Chat tab's Automations page); a code runtime lists its own.
    func listAgentsOfEveryProject() async throws -> [AgentSummary]
    /// Moves an automation between homes or toggles "callable"; returns the consent state of the moved file.
    /// A refusal throws `AgentCodedError` with the runtime's code and text.
    func moveAgent(name: String, from: AgentHomeLocation, to: AgentHomeLocation) async throws -> AgentTrust
    /// A free handle for a title; with a typed `handle`, whether it can be saved. nil when the runtime cannot say.
    func suggestAgentName(title: String, handle: String?, projectId: String?) async throws -> AgentHandleCheck?
    func deleteAgent(scope: AgentScope, name: String) async throws
    /// Deletes the file of the automation at `projectId` (its `AgentSummary.projectId`); nil is the project on screen.
    func deleteAgent(scope: AgentScope, name: String, projectId: String?) async throws
    func listAgentRuns(name: String) async throws -> [AgentRunInfo]
    func listAgentRuns(name: String, projectId: String?) async throws -> [AgentRunInfo]
    /// Runs across agents, newest first; opening a run chat marks it read.
    func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun]
    /// Pauses or resumes one agent's schedule and folder starts.
    func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws
    func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo
    /// The thinking levels a model offers (the chat picker's catalog); both nil = the app's default model.
    func thinkingCapabilities(provider: String?, model: String?) async throws -> ChatThinkingCapabilities
    /// Steps and closing text of a run chat (read without opening it).
    func runDigest(sessionId: String) async throws -> AgentRunDigest
    /// The bundled templates in the app's UI language.
    func listAgentTemplates() async throws -> [BundledAgentTemplate]
    /// Titles and connection state of the MCP connectors a template can hint at.
    func connectorState() async -> AgentConnectorState
    /// The doctor: the unattended-start preflight of the saved agent, now.
    func checkAgent(name: String, projectId: String?) async throws -> AgentCheckResult
    /// The true first user message of a chat and the tools it called.
    func chatAgentSeed(sessionId: String) async throws -> ChatAgentSeed
    /// The grants as one sentence in the app's language, each rule's words and the editor's sections; with `saved`, also how they differ from it.
    func describeGrants(_ grants: [String], saved: [String]?) async throws -> AgentGrantsDescription
    /// The runtime applies one editor change to the grants; the rule grammar stays there.
    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult
    /// Describe -> draft; nil when the runtime could not draft (the caller falls back to a plain pre-fill).
    func draftAgent(text: String) async throws -> AgentDraftResult?
    /// The runtime validates a trigger, words it and lists a schedule's next runs.
    func previewTrigger(_ trigger: AgentTrigger, count: Int) async throws -> AgentTriggerPreview
    /// The runtime's plan for the code workspaces with schedule or folder triggers: which keep a runtime for `slots` pool places.
    func listScheduledWorkspaces(paths: [String], slots: Int) async throws -> AgentWorkspacePlan
    /// Records that the user read what the file asks for (`digest` is the listing's `trustDigest`).
    func trustAgent(name: String, projectId: String?, digest: String) async throws
}

extension AgentsAPI {
    /// A stub that does not describe levels offers none.
    func thinkingCapabilities(provider: String?, model: String?) async throws -> ChatThinkingCapabilities {
        throw APIError.serverError("thinking levels are not available")
    }

    func saveAgentReportingTrust(scope: AgentScope, definition: [String: Any], precondition: AgentSavePrecondition) async throws -> AgentTrust {
        try await saveAgent(scope: scope, definition: definition)
        return .trusted
    }

    func saveAgentReportingTrust(
        scope: AgentScope, home: AgentHomeParam, definition: [String: Any], precondition: AgentSavePrecondition
    ) async throws -> AgentTrust {
        try await saveAgentReportingTrust(scope: scope, definition: definition, precondition: precondition)
    }

    func listAgentsOfEveryProject() async throws -> [AgentSummary] { try await listAgents() }

    func moveAgent(name: String, from: AgentHomeLocation, to: AgentHomeLocation) async throws -> AgentTrust {
        throw APIError.serverError(String(localized: "Moving an automation is not available."))
    }

    func deleteAgent(scope: AgentScope, name: String, projectId: String?) async throws {
        try await deleteAgent(scope: scope, name: name)
    }

    func listAgentRuns(name: String, projectId: String?) async throws -> [AgentRunInfo] {
        try await listAgentRuns(name: name)
    }

    func suggestAgentName(title: String, handle: String?, projectId: String?) async throws -> AgentHandleCheck? { nil }

    func listAgents(projectId: String?) async throws -> [AgentSummary] { try await listAgents() }

    func runAgent(name: String, test: Bool) async throws -> String {
        try await runAgent(name: name, test: test, projectId: nil, extraText: nil)
    }

    func start(_ request: AgentRunRequest) async throws -> String {
        try await runAgent(name: request.name, test: request.test, projectId: request.projectId, extraText: request.extraText)
    }

    func listAgentTemplates() async throws -> [BundledAgentTemplate] { [] }
    func connectorState() async -> AgentConnectorState { .unknown }
    func checkAgent(name: String, projectId: String?) async throws -> AgentCheckResult { AgentCheckResult(ok: true) }
    func chatAgentSeed(sessionId: String) async throws -> ChatAgentSeed { ChatAgentSeed() }
    func describeGrants(_ grants: [String], saved: [String]?) async throws -> AgentGrantsDescription { AgentGrantsDescription() }
    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult { AgentGrantEditResult(success: false) }
    func draftAgent(text: String) async throws -> AgentDraftResult? { nil }
    func previewTrigger(_ trigger: AgentTrigger, count: Int) async throws -> AgentTriggerPreview { AgentTriggerPreview(valid: true) }
    func listScheduledWorkspaces(paths: [String], slots: Int) async throws -> AgentWorkspacePlan { .empty }
    func trustAgent(name: String, projectId: String?, digest: String) async throws {}
    func resolveAgentLink(name: String, projectId: String?) async -> AgentLinkTarget? { nil }
}

extension MokunAPIService {
    /// How the displayed chat was started when an agent made it; nil for a chat the user started.
    var displayedRunOrigin: SessionRunOrigin? {
        guard let id = displayedSessionId else { return nil }
        return cachedSessions?.first { $0.id == id }?.origin
    }
}

extension MokunAPIService: AgentsAPI {
    func listAgents() async throws -> [AgentSummary] {
        try await listAgents(projectId: nil)
    }

    func listAgents(projectId: String?) async throws -> [AgentSummary] {
        var params: [String: Any] = ["locale": UiLocaleHeader.value()]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        let result: AgentListResult = try await agentsCall("listAgents", params: params)
        return result.agents
    }

    func listAgentsOfEveryProject() async throws -> [AgentSummary] {
        let result: AgentListResult = try await agentsCall("listAgents", params: ["locale": UiLocaleHeader.value(), "allProjects": true])
        return result.agents
    }

    func saveAgentReportingTrust(
        scope: AgentScope, home: AgentHomeParam, definition: [String: Any], precondition: AgentSavePrecondition
    ) async throws -> AgentTrust {
        var params: [String: Any] = ["scope": scope.rawValue, "definition": definition].merging(precondition.params) { first, _ in first }
        home.apply(to: &params)
        let raw = try await agentsRaw("saveAgent", params: params)
        return AgentTrust(wire: raw["trust"] as? String)
    }

    func moveAgent(name: String, from: AgentHomeLocation, to: AgentHomeLocation) async throws -> AgentTrust {
        let raw = try await agentsRaw("moveAgent", params: ["name": name, "from": from.wire, "to": to.wire])
        return AgentTrust(wire: raw["trust"] as? String)
    }

    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {
        try await agentsAction("saveAgent", params: ["scope": scope.rawValue, "definition": definition])
    }

    func saveAgentReportingTrust(scope: AgentScope, definition: [String: Any], precondition: AgentSavePrecondition) async throws -> AgentTrust {
        let params: [String: Any] = ["scope": scope.rawValue, "definition": definition].merging(precondition.params) { first, _ in first }
        let raw = try await agentsRaw("saveAgent", params: params)
        return AgentTrust(wire: raw["trust"] as? String)
    }

    func suggestAgentName(title: String, handle: String?, projectId: String?) async throws -> AgentHandleCheck? {
        var params: [String: Any] = handle.map { ["title": title, "handle": $0] } ?? ["title": title]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        return try await agentsCall("suggestAgentName", params: params)
    }

    func deleteAgent(scope: AgentScope, name: String) async throws {
        try await deleteAgent(scope: scope, name: name, projectId: nil)
    }

    func deleteAgent(scope: AgentScope, name: String, projectId: String?) async throws {
        var params: [String: Any] = ["scope": scope.rawValue, "name": name]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        try await agentsAction("deleteAgent", params: params)
    }

    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String {
        try await start(AgentRunRequest(name: name, projectId: projectId, extraText: extraText, test: test))
    }

    func start(_ request: AgentRunRequest) async throws -> String {
        let raw = try await agentsRaw("runAgent", params: request.params)
        guard let sessionId = raw["sessionId"] as? String else { throw APIError.decodingError }
        return sessionId
    }

    func listAgentTemplates() async throws -> [BundledAgentTemplate] {
        let result: AgentTemplateListResult = try await agentsCall("listAgentTemplates", params: ["locale": UiLocaleHeader.value()])
        return result.templates
    }

    func connectorState() async -> AgentConnectorState {
        async let catalog = try? listMcpConnectorCatalog()
        var state = AgentConnectorState()
        for entry in await catalog ?? [] {
            state.titles[entry.id] = entry.title
            if entry.isInstalled { state.connected.insert(entry.id) }
        }
        return state
    }

    func checkAgent(name: String, projectId: String?) async throws -> AgentCheckResult {
        var params: [String: Any] = ["name": name]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        return try await agentsCall("checkAgent", params: params)
    }

    func chatAgentSeed(sessionId: String) async throws -> ChatAgentSeed {
        try await agentsCall("getChatAgentSeed", params: ["sessionId": sessionId])
    }

    func describeGrants(_ grants: [String], saved: [String]?) async throws -> AgentGrantsDescription {
        try await agentsCall("describeAgentGrants", params: (["grants": grants, "saved": saved, "locale": UiLocaleHeader.value()] as [String: Any?]).compactMapValues { $0 })
    }

    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult {
        try await agentsCall("editAgentGrants", params: ["grants": grants, "change": change.json])
    }

    func draftAgent(text: String) async throws -> AgentDraftResult? {
        // `success: false` is the fallback case, not an error the user sees.
        guard let raw = try? await agentsRaw("draftAgent", params: ["text": text, "locale": UiLocaleHeader.value()]) else { return nil }
        return try? IpcJSON.decode(raw, decoder: decoder)
    }

    func previewTrigger(_ trigger: AgentTrigger, count: Int) async throws -> AgentTriggerPreview {
        try await agentsCall("previewAgentTrigger", params: ["trigger": trigger.json, "count": count, "locale": UiLocaleHeader.value()])
    }

    func listScheduledWorkspaces(paths: [String], slots: Int) async throws -> AgentWorkspacePlan {
        let raw = try await agentsRaw("listScheduledWorkspaces", params: ["paths": paths, "slots": slots])
        guard let plan = raw["plan"] else { return .empty }
        return try IpcJSON.decode(plan, decoder: decoder)
    }

    func listAgentRuns(name: String) async throws -> [AgentRunInfo] {
        try await listAgentRuns(name: name, projectId: nil)
    }

    func listAgentRuns(name: String, projectId: String?) async throws -> [AgentRunInfo] {
        var params: [String: Any] = ["name": name]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        let raw = try await agentsRaw("listAgentRuns", params: params)
        guard let runs = raw["runs"] else { return [] }
        return (try IpcJSON.decode(runs, decoder: decoder) as LossyArray<AgentRunInfo>).elements
    }

    func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] {
        var params: [String: Any] = ["filter": filter.rawValue]
        if let limit { params["limit"] = limit }
        let raw = try await agentsRaw("listAgentInbox", params: params)
        guard let runs = raw["runs"] else { return [] }
        return (try IpcJSON.decode(runs, decoder: decoder) as LossyArray<AgentInboxRun>).elements
    }

    func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {
        var params: [String: Any] = ["name": name, "scope": scope.rawValue, "paused": paused]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        try await agentsAction("setAgentPaused", params: params)
    }

    func setAgentsPaused(_ paused: Bool) async throws {
        try await agentsAction("setAgentsPaused", params: ["paused": paused])
    }

    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {
        var params: [String: Any] = ["name": name, "scope": scope.rawValue, "rule": rule]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        try await agentsAction("addAgentGrant", params: params)
    }

    func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo {
        guard let raw = try await performActionRaw(
            method: "getModelServingSlots",
            params: ["provider": provider, "model": model]
        ) else { throw APIError.decodingError }
        return try IpcJSON.decode(raw, decoder: decoder)
    }

    func thinkingCapabilities(provider: String?, model: String?) async throws -> ChatThinkingCapabilities {
        var params: [String: Any] = [:]
        if let model, !model.isEmpty { params["modelId"] = model }
        if let provider, !provider.isEmpty { params["provider"] = provider }
        guard let raw = try await performActionRaw(method: "getThinkingVariants", params: params) else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(raw, decoder: decoder)
    }

    func runDigest(sessionId: String) async throws -> AgentRunDigest {
        let messages = try await peekSession(id: sessionId).messages
        let steps = messages.filter { $0.role == .tool && $0.audience != .control }.map {
            AgentRunDigest.RawStep(toolName: $0.toolName, title: $0.presentation?.title, failed: $0.isError == true)
        }
        let result = messages.last { $0.role == .assistant && !$0.text.isEmpty }?.text
        return AgentRunDigest.make(steps: steps, resultText: result)
    }

    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {
        try AgentAskError.requireAskId(allowed: allowed, askId: askId)
        var params: [String: Any] = ["allowed": allowed]
        if let askId, !askId.isEmpty { params["toolCallId"] = askId }
        let result = try await performActionRaw(method: "resolvePermission", params: params, sessionId: sessionId) as? [String: Any]
        try AgentAskError.validate(result)
    }

    func resolveAgentLink(name: String, projectId: String?) async -> AgentLinkTarget? {
        var params: [String: Any] = ["locale": UiLocaleHeader.value()]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        guard let result: AgentListResult = try? await agentsCall("listAgents", params: params) else { return nil }
        return AgentLinkTarget.resolve(name: name, projectId: projectId, in: result, statusAgents: chromeState?.agentsStatus?.agents ?? [])
    }

    func trustAgent(name: String, projectId: String?, digest: String) async throws {
        var params: [String: Any] = ["name": name, "digest": digest]
        if let projectId, !projectId.isEmpty { params["projectId"] = projectId }
        try await agentsAction("trustAgentDefinition", params: params)
    }

    func endAgentRun(sessionId: String) async throws {
        _ = try await performActionResult(method: "cancel", params: [:], sessionId: sessionId)
    }

    // MARK: Plumbing

    /// The result object of an agent route; a `success: false` answer throws its `error`.
    private func agentsRaw(_ method: String, params: [String: Any]) async throws -> [String: Any] {
        guard let result = try await performActionRaw(method: method, params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        if (result["success"] as? Bool) == false {
            if let code = result["errorCode"] as? String {
                throw AgentCodedError(code: code, message: result["error"] as? String ?? String(localized: "The runtime refused."))
            }
            if let refusal = AgentRunRefusal(result: result), result["blocked"] != nil || method == "runAgent" { throw refusal }
            throw APIError.serverError(result["error"] as? String ?? String(localized: "The runtime refused."))
        }
        return result
    }

    private func agentsCall<T: Decodable>(_ method: String, params: [String: Any]) async throws -> T {
        try IpcJSON.decode(try await agentsRaw(method, params: params), decoder: decoder)
    }

    private func agentsAction(_ method: String, params: [String: Any]) async throws {
        _ = try await agentsRaw(method, params: params)
    }
}
