import Foundation

/// One tool step of a sub-agent run (runtime `SubAgentRunStep`) — titles and icons from the
/// runtime's tool presentation. `id` and `title` are required, the rest reads as absent when reshaped.
public struct SubAgentRunStepPresentation: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public var toolName: String?
    public let title: String
    public var subtitle: String?
    public var icon: PresentationIcon?
    /// `running` | `completed` | `failed`
    public var phase: String?
    /// Epoch milliseconds.
    public var startedAt: TimeInterval?
    public var completedAt: TimeInterval?
    /// The page this step's write streams right now (same shape as `TurnStepSnapshot.designDraft`); live-only.
    public var designDraft: DesignDraftStep?

    public init(
        id: String, toolName: String? = nil, title: String, subtitle: String? = nil,
        icon: PresentationIcon? = nil, phase: String? = nil, startedAt: TimeInterval? = nil,
        completedAt: TimeInterval? = nil, designDraft: DesignDraftStep? = nil
    ) {
        self.id = id
        self.toolName = toolName
        self.title = title
        self.subtitle = subtitle
        self.icon = icon
        self.phase = phase
        self.startedAt = startedAt
        self.completedAt = completedAt
        self.designDraft = designDraft
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        title = try c.decode(String.self, forKey: .title)
        toolName = c.lenient(String.self, .toolName)
        subtitle = c.lenient(String.self, .subtitle)
        icon = c.lenient(PresentationIcon.self, .icon)
        phase = c.lenient(String.self, .phase)
        startedAt = c.lenient(Double.self, .startedAt)
        completedAt = c.lenient(Double.self, .completedAt)
        designDraft = c.lenient(DesignDraftStep.self, .designDraft)
    }
}

/// Host-reported usage summed over a run's turns.
public struct SubAgentRunUsage: Codable, Hashable, Sendable {
    public var promptTokens: Int?
    public var completionTokens: Int?
    public var costUsd: Double?

    public init(promptTokens: Int? = nil, completionTokens: Int? = nil, costUsd: Double? = nil) {
        self.promptTokens = promptTokens
        self.completionTokens = completionTokens
        self.costUsd = costUsd
    }
}

/// The runtime's record of one sub-agent run (`SubAgentRunPresentation`). Identity fields are
/// required; every other field is optional and decoded leniently, and a step of the wrong shape
/// drops itself, so a reshaped field never breaks the message or state frame.
public struct SubAgentRunPresentation: Codable, Hashable, Sendable {
    public let agentId: String
    public let name: String
    /// Drink key of the agent's cup; unknown or absent draws the fallback.
    public var icon: String?
    /// Tool call (`spawn_subagent` / `subagent_task`) that started this run: the step it anchors to.
    public var spawnToolCallId: String?
    public var title: String?
    /// `running` | `completed` | `failed` | `interrupted`
    public var status: String?
    /// The full brief (spawn) or the main agent's message (resume).
    public var brief: String?
    /// Epoch milliseconds.
    public var startedAt: TimeInterval?
    public var endedAt: TimeInterval?
    /// What the agent does right now; cleared at the end.
    public var activity: String?
    public var steps: [SubAgentRunStepPresentation]
    /// The report the run handed the main agent, set when it finishes.
    public var report: String?
    public var omittedSteps: Int?
    public var turns: Int?
    public var usage: SubAgentRunUsage?
    /// `explore` | `general`
    public var agentType: String?
    /// Name of the agent file it runs as; shown in place of `agentType`.
    public var definition: String?
    public var resumed: Bool?

    public init(
        agentId: String, name: String, icon: String? = nil, spawnToolCallId: String? = nil,
        title: String? = nil, status: String? = nil, brief: String? = nil, startedAt: TimeInterval? = nil,
        endedAt: TimeInterval? = nil, activity: String? = nil, steps: [SubAgentRunStepPresentation] = [],
        report: String? = nil, omittedSteps: Int? = nil, turns: Int? = nil, usage: SubAgentRunUsage? = nil,
        agentType: String? = nil, definition: String? = nil, resumed: Bool? = nil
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
        self.agentType = agentType
        self.definition = definition
        self.resumed = resumed
    }

    public init(from decoder: any Decoder) throws {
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
        steps = (c.lenient([LossyElement<SubAgentRunStepPresentation>].self, .steps) ?? []).compactMap(\.value)
        report = c.lenient(String.self, .report)
        omittedSteps = c.lenient(Int.self, .omittedSteps)
        turns = c.lenient(Int.self, .turns)
        usage = c.lenient(SubAgentRunUsage.self, .usage)
        agentType = c.lenient(String.self, .agentType)
        definition = c.lenient(String.self, .definition)
        resumed = c.lenient(Bool.self, .resumed)
    }
}
