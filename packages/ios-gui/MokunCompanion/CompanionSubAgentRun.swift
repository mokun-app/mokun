import Foundation

/// The runtime's run record (`SubAgentRunPresentation`) as the phone reads it. Identity fields are required;
/// every other field is optional and decoded leniently, so a reshaped field never breaks the state frame.
struct CompanionSubAgentRun: Codable, Hashable {
    let agentId: String
    let name: String
    /// Drink key of the agent's cup (`sub-agent-<icon>` image set).
    var icon: String? = nil
    /// Tool call that started this run: the rail step it anchors to.
    var spawnToolCallId: String? = nil
    var title: String? = nil
    /// `running` | `completed` | `failed` | `interrupted`
    var status: String? = nil
    /// The full brief (spawn) or the main agent's message (resume).
    var brief: String? = nil
    /// Epoch milliseconds.
    var startedAt: Double? = nil
    var endedAt: Double? = nil
    /// What the agent does right now; cleared at the end.
    var activity: String? = nil
    var steps: [CompanionSubAgentStep] = []
    var report: String? = nil
    var omittedSteps: Int? = nil
    var turns: Int? = nil
    var usage: CompanionSubAgentUsage? = nil

    var isRunning: Bool { state == .running }
    var isFailed: Bool { state == .failed }
    var state: CompanionSubAgentState { CompanionSubAgentState(raw: status) }

    private enum CodingKeys: String, CodingKey {
        case agentId, name, icon, spawnToolCallId, title, status, brief, startedAt, endedAt
        case activity, steps, report, omittedSteps, turns, usage
    }

    init(
        agentId: String, name: String, icon: String? = nil, spawnToolCallId: String? = nil,
        title: String? = nil, status: String? = nil, brief: String? = nil, startedAt: Double? = nil,
        endedAt: Double? = nil, activity: String? = nil, steps: [CompanionSubAgentStep] = [],
        report: String? = nil, omittedSteps: Int? = nil, turns: Int? = nil, usage: CompanionSubAgentUsage? = nil
    ) {
        self.agentId = agentId
        self.name = name
        self.icon = icon
        self.spawnToolCallId = spawnToolCallId
        self.title = title
        self.status = status
        self.brief = brief
        self.startedAt = startedAt
        self.endedAt = endedAt
        self.activity = activity
        self.steps = steps
        self.report = report
        self.omittedSteps = omittedSteps
        self.turns = turns
        self.usage = usage
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        agentId = try c.decode(String.self, forKey: .agentId)
        name = try c.decode(String.self, forKey: .name)
        icon = c.lenient(String.self, .icon)
        spawnToolCallId = c.lenient(String.self, .spawnToolCallId)
        title = c.lenient(String.self, .title)
        status = c.lenient(String.self, .status)
        brief = c.lenient(String.self, .brief)
        startedAt = c.lenient(Double.self, .startedAt)
        endedAt = c.lenient(Double.self, .endedAt)
        activity = c.lenient(String.self, .activity)
        steps = (c.lenient([LossyStep].self, .steps) ?? []).compactMap(\.step)
        report = c.lenient(String.self, .report)
        omittedSteps = c.lenient(Int.self, .omittedSteps)
        turns = c.lenient(Int.self, .turns)
        usage = c.lenient(CompanionSubAgentUsage.self, .usage)
    }
}

/// A run's lifecycle as the phone draws it; a status this build does not know draws no status line.
enum CompanionSubAgentState: Equatable {
    case running, completed, failed, interrupted, unknown

    init(raw: String?) {
        switch raw {
        case "running": self = .running
        case "completed": self = .completed
        case "failed": self = .failed
        case "interrupted": self = .interrupted
        default: self = .unknown
        }
    }
}

/// One tool call of a run (`SubAgentRunStep`).
struct CompanionSubAgentStep: Codable, Hashable, Identifiable {
    let id: String
    var toolName: String? = nil
    let title: String
    var subtitle: String? = nil
    /// A `PresentationIcon` raw value; an unknown one draws the generic tool glyph.
    var icon: String? = nil
    /// `running` | `completed` | `failed`
    var phase: String? = nil
    var startedAt: Double? = nil
    var completedAt: Double? = nil

    var presentationIcon: PresentationIcon { icon.flatMap(PresentationIcon.init(rawValue:)) ?? .tool }
}

/// Host-reported usage summed over the run's turns.
struct CompanionSubAgentUsage: Codable, Hashable {
    var promptTokens: Int? = nil
    var completionTokens: Int? = nil
    var costUsd: Double? = nil

    var totalTokens: Int? {
        guard promptTokens != nil || completionTokens != nil else { return nil }
        return (promptTokens ?? 0) + (completionTokens ?? 0)
    }
}

/// A step that decodes to nil when its shape is wrong, so one bad step drops itself, not the run.
private struct LossyStep: Decodable {
    let step: CompanionSubAgentStep?
    init(from decoder: Decoder) throws {
        step = try? CompanionSubAgentStep(from: decoder)
    }
}

extension KeyedDecodingContainer {
    /// A field that is absent, null or reshaped reads as nil.
    fileprivate func lenient<T: Decodable>(_ type: T.Type, _ key: Key) -> T? {
        (try? decodeIfPresent(type, forKey: key)) ?? nil
    }
}
