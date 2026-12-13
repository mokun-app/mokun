import Foundation

// What the editor reads of a model's server and of a run chat: the serving verdict, a run's steps and the latest test run.

/// `getModelServingSlots` result: where a model runs and how many requests its server decodes at once.
struct ModelServingSlotsInfo: Decodable, Hashable, Sendable {
    /// `local`, `remote` or `unknown`.
    let locality: String
    let slots: Int?
    /// The runtime's verdict: a background run competes with the chat on this server (show the single-slot note).
    let warn: Bool
    /// Unattended runs of an agent on this model wait their turn while another run or one of the user's chats uses the server.
    let gated: Bool

    init(locality: String, slots: Int?, warn: Bool = false, gated: Bool = false) {
        self.locality = locality
        self.slots = slots
        self.warn = warn
        self.gated = gated
    }

    private enum CodingKeys: String, CodingKey { case locality, slots, warn, gated }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        locality = (try? c.decodeIfPresent(String.self, forKey: .locality)) ?? "unknown"
        slots = try? c.decodeIfPresent(Int.self, forKey: .slots)
        warn = (try? c.decodeIfPresent(Bool.self, forKey: .warn)) ?? false
        gated = (try? c.decodeIfPresent(Bool.self, forKey: .gated)) ?? false
    }
}

/// What the editor's "Test run" panel shows of a run chat: its steps and closing text.
struct AgentRunDigest: Hashable, Sendable {
    struct Step: Hashable, Sendable, Identifiable {
        let id: Int
        let title: String
        let failed: Bool
    }

    struct RawStep: Sendable {
        var toolName: String?
        var title: String?
        var failed: Bool
    }

    /// Tool names in first-use order, unique (grant suggestions).
    var tools: [String]
    var steps: [Step]
    /// Start of the run's last assistant text.
    var excerpt: String?

    static let excerptLimit = 600

    static func make(steps raw: [RawStep], resultText: String?) -> AgentRunDigest {
        var steps: [Step] = []
        for step in raw {
            let title = (step.title ?? step.toolName ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            if !title.isEmpty { steps.append(Step(id: steps.count, title: title, failed: step.failed)) }
        }
        let text = resultText?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return AgentRunDigest(
            tools: AgentGrantRules.toolNames(raw.map(\.toolName)),
            steps: steps,
            excerpt: text.isEmpty ? nil : String(text.prefix(excerptLimit))
        )
    }
}

/// The agent's latest test run, as listed by `listAgentRuns`, with its digest.
struct AgentTestRun: Hashable, Sendable {
    let sessionId: String
    let status: AgentRunStatus
    /// Epoch milliseconds.
    let startedAt: Double
    let endedAt: Double?
    let digest: AgentRunDigest

    var duration: TimeInterval? { endedAt.map { max(($0 - startedAt) / 1000, 0) } }
}
