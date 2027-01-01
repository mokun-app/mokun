import Foundation

/// One step of a turn's rail (runtime `TurnStepSnapshot`). Copy and change a field rather than
/// rebuilding the value, so a field added here is never lost on the way.
public struct TurnStepSnapshot: Codable, Identifiable, Hashable, Sendable {
    public var id: String
    public var kind: PresentationKind
    public var phase: PresentationPhase
    public var title: String
    public var summary: String
    public var subtitle: String?
    public var icon: PresentationIcon
    public var reasoning: String?
    public var toolCallId: String?
    public var toolName: String?
    public var argsPreview: String?
    public var targetPath: String?
    /// MCP tools: the display name of the owning server (runtime `mcpServer`).
    public var mcpServer: String?
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    public var subAgentId: String?
    /// Absolute file a running step reads or writes (runtime `resolve-step-target.ts`); live-only.
    public var resolvedPath: String?
    /// `"write"` when the step writes `resolvedPath`, `"read"` when it only reads it; a string so an unknown value never fails the step.
    public var resolvedAccess: String?
    /// Shell command body — shown on expand only (collapsed rail stays Running/Ran).
    public var command: String?
    public var startedAt: TimeInterval?
    public var completedAt: TimeInterval?
    public var thinkingDurationMs: Int?
    public var additions: Int?
    public var deletions: Int?
    /// UI-only unified diff — light wire strips; expand restores via fetchTurnDetails.
    public var diff: String?
    /// Expand-only action lines from dual-channel tool results.
    public var actions: [String]?
    /// What a running tool does right now (runtime `display-catalog/tool-progress.ts`); live-only.
    public var activity: String?
    /// The last lines a running tool printed so far (runtime `liveOutputTail`); live-only.
    public var liveOutput: String?
    /// The shell task a running call waits on, stoppable on its own; live-only.
    public var shellTaskId: String?
    /// The typed expand body a running tool has so far (the pages it read); live-only, like `liveOutput`.
    public var detail: StepDetail?
    /// Completed MCP tool step with an inline view — see `McpAppBinding`.
    public var mcpApp: McpAppBinding?
    /// The page a running write step is drafting (live-only); the Design preview shows it.
    public var designDraft: DesignDraftStep?
    /// Catalog keys behind `title` (see `StepPhraseKeys`).
    public var phrases: StepPhraseKeys?
    /// `browser` steps: the page, its picture and the card the stretch folds into.
    public var browser: BrowserStepFacts?
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    public var outcome: String?
    /// Set on a finished step that did its job and still asks for a look (a test run with failed tests).
    public var tone: StepTone?
    /// The program a shell step runs (`npm`); present while running too.
    public var program: String?
    /// `answer` steps: the transcript message whose prose the rail paints (runtime `messageId`).
    public var messageId: String?
    /// Whether this step's `additions` / `deletions` belong in a diff total (runtime `countsInDiff`); sum the steps that carry it, never decide which write.
    public var countsInDiff: Bool?

    public var titleKey: String? { phrases?.title?.key }

    public init(
        id: String, kind: PresentationKind, phase: PresentationPhase, title: String, summary: String,
        subtitle: String? = nil, icon: PresentationIcon, reasoning: String? = nil, toolCallId: String? = nil,
        toolName: String? = nil, argsPreview: String? = nil, targetPath: String? = nil, mcpServer: String? = nil,
        subAgentId: String? = nil, resolvedPath: String? = nil, resolvedAccess: String? = nil,
        command: String? = nil, startedAt: TimeInterval? = nil, completedAt: TimeInterval? = nil,
        thinkingDurationMs: Int? = nil, additions: Int? = nil, deletions: Int? = nil, diff: String? = nil,
        actions: [String]? = nil, activity: String? = nil, liveOutput: String? = nil, shellTaskId: String? = nil, mcpApp: McpAppBinding? = nil,
        designDraft: DesignDraftStep? = nil, phrases: StepPhraseKeys? = nil, browser: BrowserStepFacts? = nil,
        outcome: String? = nil, program: String? = nil, messageId: String? = nil, countsInDiff: Bool? = nil,
        detail: StepDetail? = nil, tone: StepTone? = nil
    ) {
        self.id = id
        self.kind = kind
        self.phase = phase
        self.title = title
        self.summary = summary
        self.subtitle = subtitle
        self.icon = icon
        self.reasoning = reasoning
        self.toolCallId = toolCallId
        self.toolName = toolName
        self.argsPreview = argsPreview
        self.targetPath = targetPath
        self.mcpServer = mcpServer
        self.subAgentId = subAgentId
        self.resolvedPath = resolvedPath
        self.resolvedAccess = resolvedAccess
        self.command = command
        self.startedAt = startedAt
        self.completedAt = completedAt
        self.thinkingDurationMs = thinkingDurationMs
        self.additions = additions
        self.deletions = deletions
        self.diff = diff
        self.actions = actions
        self.activity = activity
        self.liveOutput = liveOutput
        self.shellTaskId = shellTaskId
        self.mcpApp = mcpApp
        self.designDraft = designDraft
        self.phrases = phrases
        self.browser = browser
        self.outcome = outcome
        self.tone = tone
        self.program = program
        self.messageId = messageId
        self.countsInDiff = countsInDiff
        self.detail = detail
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        kind = try c.decode(PresentationKind.self, forKey: .kind)
        phase = try c.decode(PresentationPhase.self, forKey: .phase)
        title = try c.decode(String.self, forKey: .title)
        summary = try c.decode(String.self, forKey: .summary)
        subtitle = try c.decodeIfPresent(String.self, forKey: .subtitle)
        icon = try c.decode(PresentationIcon.self, forKey: .icon)
        reasoning = try c.decodeIfPresent(String.self, forKey: .reasoning)
        toolCallId = try c.decodeIfPresent(String.self, forKey: .toolCallId)
        toolName = try c.decodeIfPresent(String.self, forKey: .toolName)
        argsPreview = try c.decodeIfPresent(String.self, forKey: .argsPreview)
        targetPath = try c.decodeIfPresent(String.self, forKey: .targetPath)
        subAgentId = try c.decodeIfPresent(String.self, forKey: .subAgentId)
        command = try c.decodeIfPresent(String.self, forKey: .command)
        startedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .startedAt)
        completedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .completedAt)
        thinkingDurationMs = try c.decodeIfPresent(Int.self, forKey: .thinkingDurationMs)
        additions = try c.decodeIfPresent(Int.self, forKey: .additions)
        deletions = try c.decodeIfPresent(Int.self, forKey: .deletions)
        diff = try c.decodeIfPresent(String.self, forKey: .diff)
        activity = try c.decodeIfPresent(String.self, forKey: .activity)
        mcpApp = try c.decodeIfPresent(McpAppBinding.self, forKey: .mcpApp)
        outcome = try c.decodeIfPresent(String.self, forKey: .outcome)
        program = try c.decodeIfPresent(String.self, forKey: .program)
        messageId = try c.decodeIfPresent(String.self, forKey: .messageId)
        countsInDiff = try c.decodeIfPresent(Bool.self, forKey: .countsInDiff)
        mcpServer = c.lenient(String.self, .mcpServer)
        resolvedPath = c.lenient(String.self, .resolvedPath)
        resolvedAccess = c.lenient(String.self, .resolvedAccess)
        actions = c.lenient([String].self, .actions)
        liveOutput = c.lenient(String.self, .liveOutput)
        shellTaskId = c.lenient(String.self, .shellTaskId)
        detail = c.lenient(StepDetail.self, .detail)
        designDraft = c.lenient(DesignDraftStep.self, .designDraft)
        phrases = c.lenient(StepPhraseKeys.self, .phrases)
        tone = c.lenient(StepTone.self, .tone)
        browser = c.lenient(BrowserStepFacts.self, .browser)
    }
}
