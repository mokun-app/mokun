import Foundation

// Agents (`agent/agent-runs/agents-wire.ts`): the runtime pushes `agentsStatus` with
// every state frame; the roster and the results inbox are read on demand.
// Everything here is a hint surface — a field this build cannot read falls
// back to "not set" instead of dropping the frame that carries it.

extension KeyedDecodingContainer {
    /// A field that is absent, null or reshaped reads as nil.
    func lenient<T: Decodable>(_ type: T.Type, _ key: Key) -> T? {
        try? decodeIfPresent(type, forKey: key)
    }
}

/// A run that waits for an answer (`agentsStatus.waiting`).
struct CompanionAgentWaiting: Decodable, Equatable, Identifiable {
    let sessionId: String
    var agent: String
    var title: String
    var projectId: String
    var toolName: String?
    /// `toolName` as a person reads it.
    var toolLabel: String?
    var reason: String?
    /// The pending ask's tool call id; an answer names it so a replaced ask is not answered by mistake.
    var askId: String?
    /// Present on a dry run's question about one MCP tool: run it for real or skip it.
    var dryRun: DryRunAsk?

    var id: String { sessionId }

    struct DryRunAsk: Decodable, Equatable {
        /// What the server says about the tool; a claim, not a class.
        enum Hint: String, Decodable { case reads, destructive }
        var hint: Hint?

        init(hint: Hint? = nil) { self.hint = hint }

        private enum CodingKeys: String, CodingKey { case hint }

        init(from decoder: Decoder) throws {
            hint = try? decoder.container(keyedBy: CodingKeys.self).decodeIfPresent(Hint.self, forKey: .hint)
        }
    }

    private enum CodingKeys: String, CodingKey {
        case sessionId, agent, title, projectId, toolName, toolLabel, reason, askId, dryRun
    }

    init(sessionId: String, agent: String, title: String, projectId: String = "",
         toolName: String? = nil, toolLabel: String? = nil, reason: String? = nil, askId: String? = nil,
         dryRun: DryRunAsk? = nil) {
        self.askId = askId
        self.dryRun = dryRun
        self.sessionId = sessionId
        self.agent = agent
        self.title = title
        self.projectId = projectId
        self.toolName = toolName
        self.toolLabel = toolLabel
        self.reason = reason
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        agent = c.lenient(String.self, .agent) ?? ""
        title = c.lenient(String.self, .title) ?? agent
        projectId = c.lenient(String.self, .projectId) ?? ""
        toolName = c.lenient(String.self, .toolName)
        toolLabel = c.lenient(String.self, .toolLabel)
        reason = c.lenient(String.self, .reason)
        askId = c.lenient(String.self, .askId)
        dryRun = c.lenient(DryRunAsk.self, .dryRun)
    }

    /// What the run asks for, in the words a person reads.
    var askLabel: String? {
        [toolLabel, toolName].compactMap { $0 }.first { !$0.isEmpty }
    }
}

/// One agent of the visible scopes (`agentsStatus.agents`).
struct CompanionAgentEntry: Decodable, Equatable, Identifiable {
    let name: String
    var title: String
    var projectId: String
    /// ISO 8601; absent when paused or without a schedule.
    var nextRunAt: String?
    var paused: Bool
    /// Preflight problems of the current definition.
    var problemCount: Int
    /// The preflight lists `needs_trust`: the agent waits for the person to trust it on the Mac.
    var needsTrust = false

    var id: String { "\(projectId)|\(name)" }

    private enum CodingKeys: String, CodingKey {
        case name, title, projectId, nextRunAt, paused, diagnostics
    }

    init(name: String, title: String? = nil, projectId: String = "", nextRunAt: String? = nil,
         paused: Bool = false, problemCount: Int = 0, needsTrust: Bool = false) {
        self.needsTrust = needsTrust
        self.name = name
        self.title = title ?? name
        self.projectId = projectId
        self.nextRunAt = nextRunAt
        self.paused = paused
        self.problemCount = problemCount
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        title = c.lenient(String.self, .title) ?? name
        projectId = c.lenient(String.self, .projectId) ?? ""
        nextRunAt = c.lenient(String.self, .nextRunAt)
        paused = c.lenient(Bool.self, .paused) ?? false
        let problems = c.lenient([LossySlot<CompanionAgentProblem>].self, .diagnostics)?.compactMap(\.value) ?? []
        problemCount = c.lenient([AnyDecodable].self, .diagnostics)?.count ?? 0
        needsTrust = problems.contains { $0.code == "needs_trust" }
    }
}

/// Counts the elements of an array whose shape this build does not need.
struct AnyDecodable: Decodable {
    init(from decoder: Decoder) throws {}
}

/// One list element that decodes to nil instead of failing the list.
struct LossySlot<V: Decodable>: Decodable {
    let value: V?
    init(from decoder: Decoder) throws { value = try? V(from: decoder) }
}

/// The `agentsStatus` state field and the `getAgentsStatus` result.
struct CompanionAgentsStatus: Codable, Equatable {
    var waiting: [CompanionAgentWaiting] = []
    /// Finished unattended runs the user has not opened (quiet ones excluded).
    var unreadCount = 0
    /// Global pause: no schedule or folder start anywhere.
    var paused = false
    var agents: [CompanionAgentEntry] = []

    init() {}

    private enum CodingKeys: String, CodingKey { case waiting, unreadCount, paused, agents }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        waiting = Self.elements(CompanionAgentWaiting.self, in: c, .waiting)
        unreadCount = c.lenient(Int.self, .unreadCount) ?? 0
        paused = c.lenient(Bool.self, .paused) ?? false
        agents = Self.elements(CompanionAgentEntry.self, in: c, .agents)
    }

    /// A list that keeps every element it can read.
    static func elements<T: Decodable, K: CodingKey>(
        _ type: T.Type, in c: KeyedDecodingContainer<K>, _ key: K
    ) -> [T] {
        (try? c.decodeIfPresent([LossySlot<T>].self, forKey: key))?.compactMap(\.value) ?? []
    }
}

extension CompanionAgentsStatus {
    /// The status entry of a listed agent: by project and handle; a summary without a project matches only an
    /// unambiguous handle (two projects may hold agents of the same name).
    func entry(for agent: CompanionAgentSummary) -> CompanionAgentEntry? {
        let named = agents.filter { $0.name == agent.name }
        if !agent.projectId.isEmpty { return named.first { $0.projectId == agent.projectId } }
        return named.count == 1 ? named[0] : nil
    }

    /// `CompanionState` is Codable for the offline chat cache; live agent
    /// status is never cached, so nothing is written.
    func encode(to encoder: Encoder) throws {}
}

/// One agent as the roster shows it (`listAgents`; the definition's file path is never sent to a phone).
struct CompanionAgentSummary: Decodable, Equatable, Identifiable {
    let name: String
    var title: String
    var description: String
    /// `project`, `user`, or a read-only import source.
    var source: String
    var readOnly: Bool
    var paused: Bool
    var nextRunAt: String?
    var waiting: Bool
    var notifyMode: String
    /// The chat project the agent belongs to; empty when the runtime did not say (an app-wide agent).
    var projectId: String
    /// `untrusted` or `changed` until the person trusted the file on the Mac; anything else counts as trusted.
    var trust: String?
    /// The one status the runtime ranked for the row, and its name in the phone's language; an older Mac sends neither.
    var status: String?
    var statusLabel: String?

    var id: String { "\(projectId)|\(source)|\(name)" }

    /// The agent does not run on its own until it is trusted on the Mac.
    var needsTrust: Bool { trust == "untrusted" || trust == "changed" }

    /// The scope a pause addresses; nil for read-only imports.
    var writeScope: String? { ["project", "user"].contains(source) ? source : nil }

    private enum CodingKeys: String, CodingKey {
        case name, title, description, source, readOnly, paused, nextRunAt, waiting, notifyMode, projectId, trust
        case status, statusLabel
    }

    init(name: String, title: String? = nil, description: String = "", source: String = "project",
         readOnly: Bool = false, paused: Bool = false, nextRunAt: String? = nil,
         waiting: Bool = false, notifyMode: String = "always", projectId: String = "", trust: String? = nil,
         status: String? = nil, statusLabel: String? = nil) {
        self.status = status
        self.statusLabel = statusLabel
        self.trust = trust
        self.projectId = projectId
        self.name = name
        self.title = title ?? name
        self.description = description
        self.source = source
        self.readOnly = readOnly
        self.paused = paused
        self.nextRunAt = nextRunAt
        self.waiting = waiting
        self.notifyMode = notifyMode
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        title = c.lenient(String.self, .title) ?? name
        description = c.lenient(String.self, .description) ?? ""
        source = c.lenient(String.self, .source) ?? "project"
        readOnly = c.lenient(Bool.self, .readOnly) ?? false
        paused = c.lenient(Bool.self, .paused) ?? false
        nextRunAt = c.lenient(String.self, .nextRunAt)
        waiting = c.lenient(Bool.self, .waiting) ?? false
        notifyMode = c.lenient(String.self, .notifyMode) ?? "always"
        projectId = c.lenient(String.self, .projectId) ?? ""
        trust = c.lenient(String.self, .trust)
        status = c.lenient(String.self, .status)
        statusLabel = c.lenient(String.self, .statusLabel)
    }
}
