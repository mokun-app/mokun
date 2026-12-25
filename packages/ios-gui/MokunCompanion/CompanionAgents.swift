import Foundation

// Agents (`agent/agent-runs/agents-wire.ts`): the runtime pushes `agentsStatus` with
// every state frame; the roster and the results inbox are read on demand.
// Everything here is a hint surface — a field this build cannot read falls
// back to "not set" instead of dropping the frame that carries it.

private extension KeyedDecodingContainer {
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

/// A preflight fact (`{code, subject?}`); the phone words the code and never shows the subject (it can be a path).
struct CompanionAgentProblem: Decodable, Equatable {
    let code: String
    var subject: String?

    private enum CodingKeys: String, CodingKey { case code, subject }

    init(code: String, subject: String? = nil) {
        self.code = code
        self.subject = subject
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        code = try c.decode(String.self, forKey: .code)
        subject = c.lenient(String.self, .subject)
    }
}

/// The phone's words for the runtime's language-free problem codes. A code it does not know reads as a
/// generic sentence, never as the code; paths and commands are not part of any sentence.
enum CompanionAgentProblemText {
    static func sentence(code: String) -> String {
        switch code {
        case "needs_trust": return String(localized: "Not trusted yet. Open the automation on your \(HostKind.current.name) and trust it first.")
        case "model_no_endpoint", "model_unreachable": return String(localized: "The model cannot be reached.")
        case "mcp_not_connected", "mcp_disconnected": return String(localized: "A connection the automation needs is not connected.")
        case "script_not_granted": return String(localized: "Its command is not allowed when unattended. Allow it on your \(HostKind.current.name).")
        case "folder_missing", "folder_unreadable": return String(localized: "A folder the automation watches is missing or unreadable.")
        case "agent_busy": return String(localized: "Skipped: the previous run was still going.")
        case "queue_removed": return String(localized: "This queued run was removed before it started.")
        case "missed": return String(localized: "Skipped: the \(HostKind.current.name) was not running when it was due.")
        default: return String(localized: "Mokun cannot start this automation right now.")
        }
    }

    private static let known: Set<String> = [
        "needs_trust", "model_no_endpoint", "model_unreachable", "mcp_not_connected", "mcp_disconnected",
        "script_not_granted", "folder_missing", "folder_unreadable", "agent_busy", "missed", "queue_removed"
    ]

    /// A runtime message in words: machine codes (`code:subject; code`) become sentences, other text stays.
    static func humanize(_ text: String) -> String {
        let codes = text.split(separator: ";").compactMap { part -> String? in
            let code = part.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false).first
                .map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
            return known.contains(code) ? code : nil
        }
        if !codes.isEmpty { return codes.map(sentence(code:)).joined(separator: " ") }
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let looksLikeCode = trimmed.contains("_") && !trimmed.contains(" ")
            && trimmed.allSatisfy { $0.isLowercase || $0.isNumber || $0 == "_" }
        return looksLikeCode ? sentence(code: trimmed) : text
    }

    static func skipped(_ count: Int?) -> String? {
        guard let count, count > 1 else { return nil }
        return String(localized: "Skipped \(count)×")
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

    var id: String { "\(projectId)|\(source)|\(name)" }

    /// The agent does not run on its own until it is trusted on the Mac.
    var needsTrust: Bool { trust == "untrusted" || trust == "changed" }

    /// The scope a pause addresses; nil for read-only imports.
    var writeScope: String? { ["project", "user"].contains(source) ? source : nil }

    private enum CodingKeys: String, CodingKey {
        case name, title, description, source, readOnly, paused, nextRunAt, waiting, notifyMode, projectId, trust
    }

    init(name: String, title: String? = nil, description: String = "", source: String = "project",
         readOnly: Bool = false, paused: Bool = false, nextRunAt: String? = nil,
         waiting: Bool = false, notifyMode: String = "always", projectId: String = "", trust: String? = nil) {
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
    }
}

enum CompanionAgentInboxFilter: String, CaseIterable, Identifiable {
    case all, unread, problems
    var id: String { rawValue }
}

/// One run in the cross-agent results inbox (`listAgentInbox`).
struct CompanionAgentInboxRun: Decodable, Equatable, Identifiable {
    let sessionId: String
    var agent: String
    var title: String
    var projectId: String
    /// `running`, `waiting`, `completed`, `failed`, `cancelled`, `skipped`, `blocked` or a value a newer Mac adds (kept as is).
    var status: String
    /// Epoch ms.
    var startedAt: Double
    var endedAt: Double?
    var unread: Bool
    var problem: Bool
    var reason: String?
    var quiet: Bool
    var notifyMode: String?
    /// A skip record stands for this many identical skips in a row.
    var skipCount: Int?

    var id: String { sessionId }

    /// False for a record of an occurrence that never started (skipped, blocked): its id opens no chat.
    var hasChat: Bool

    /// What a Mac that does not send `hasChat` implies by the status.
    private static func startedAChat(_ status: String) -> Bool { status != "blocked" && status != "skipped" }

    private enum CodingKeys: String, CodingKey {
        case sessionId, agent, title, projectId, status, startedAt, endedAt
        case unread, problem, reason, reasonCodes, quiet, notifyMode, skipCount, hasChat
    }

    init(sessionId: String, agent: String = "", title: String = "", projectId: String = "",
         status: String, startedAt: Double = 0, endedAt: Double? = nil, unread: Bool = false,
         problem: Bool = false, reason: String? = nil, quiet: Bool = false, notifyMode: String? = nil,
         skipCount: Int? = nil) {
        self.skipCount = skipCount
        self.hasChat = Self.startedAChat(status)
        self.sessionId = sessionId
        self.agent = agent
        self.title = title
        self.projectId = projectId
        self.status = status
        self.startedAt = startedAt
        self.endedAt = endedAt
        self.unread = unread
        self.problem = problem
        self.reason = reason
        self.quiet = quiet
        self.notifyMode = notifyMode
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        sessionId = try c.decode(String.self, forKey: .sessionId)
        agent = c.lenient(String.self, .agent) ?? ""
        title = c.lenient(String.self, .title) ?? agent
        projectId = c.lenient(String.self, .projectId) ?? ""
        status = c.lenient(String.self, .status) ?? "unknown"
        startedAt = c.lenient(Double.self, .startedAt) ?? 0
        endedAt = c.lenient(Double.self, .endedAt)
        unread = c.lenient(Bool.self, .unread) ?? false
        problem = c.lenient(Bool.self, .problem) ?? false
        // The Mac sends a phone codes instead of free text; `CompanionAgentProblemText` puts them into words.
        reason = c.lenient(String.self, .reason) ?? c.lenient([String].self, .reasonCodes)?.joined(separator: "; ")
        quiet = c.lenient(Bool.self, .quiet) ?? false
        notifyMode = c.lenient(String.self, .notifyMode)
        skipCount = c.lenient(Int.self, .skipCount)
        hasChat = c.lenient(Bool.self, .hasChat) ?? Self.startedAChat(status)
    }
}

/// The IPC reply envelope `{ result: { success, ... } }`.
struct CompanionAgentsReply<R: Decodable>: Decodable {
    let result: R?
}

struct CompanionAgentListResult: Decodable {
    let success: Bool?
    let agents: [CompanionAgentSummary]?
    let error: String?

    private enum CodingKeys: String, CodingKey { case success, agents, error }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        success = c.lenient(Bool.self, .success)
        error = c.lenient(String.self, .error)
        agents = CompanionAgentsStatus.elements(CompanionAgentSummary.self, in: c, .agents)
    }
}

struct CompanionAgentInboxResult: Decodable {
    let success: Bool?
    let runs: [CompanionAgentInboxRun]?
    let error: String?

    private enum CodingKeys: String, CodingKey { case success, runs, error }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        success = c.lenient(Bool.self, .success)
        error = c.lenient(String.self, .error)
        runs = CompanionAgentsStatus.elements(CompanionAgentInboxRun.self, in: c, .runs)
    }
}
