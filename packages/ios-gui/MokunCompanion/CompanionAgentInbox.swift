import Foundation

// The results inbox and the replies of the roster and inbox reads (`agent/agent-runs/agent-run-wire.ts`).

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
    /// Why the run did not go well, as the runtime words it for a phone.
    var reasonText: String?
    /// The runtime's verdict whether the run's end is news; nil from a Mac that does not send it.
    var notifies: Bool?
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
        case unread, problem, reasonText, reasonCodes, notifies, quiet, notifyMode, skipCount, hasChat
    }

    init(sessionId: String, agent: String = "", title: String = "", projectId: String = "",
         status: String, startedAt: Double = 0, endedAt: Double? = nil, unread: Bool = false,
         problem: Bool = false, reasonText: String? = nil, notifies: Bool? = nil, quiet: Bool = false,
         notifyMode: String? = nil, skipCount: Int? = nil) {
        self.notifies = notifies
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
        self.reasonText = reasonText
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
        // An older Mac sends a phone codes without words: the generic sentence stands for them.
        let codes = c.lenient([String].self, .reasonCodes) ?? []
        reasonText = c.lenient(String.self, .reasonText) ?? (codes.isEmpty ? nil : CompanionAgentProblemText.unknown)
        notifies = c.lenient(Bool.self, .notifies)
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
