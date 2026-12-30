import Foundation

/// The structured presentation of a committed transcript message (runtime `MessagePresentation`).
/// A card or row field of the wrong shape reads as absent; the fields that name the step are required.
public struct MessagePresentation: Codable, Hashable, Sendable {
    public var kind: PresentationKind
    public var phase: PresentationPhase
    public var title: String
    public var subtitle: String?
    public var summary: String
    public var icon: PresentationIcon
    public var argsPreview: String?
    public var targetPath: String?
    /// MCP tools: the display name of the owning server.
    public var mcpServer: String?
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    public var subAgentId: String?
    public var command: String?
    public var query: String?
    public var startedAt: TimeInterval?
    public var completedAt: TimeInterval?
    public var thinkingDurationMs: Int?
    /// Catalog keys behind `title` (see `StepPhraseKeys`).
    public var phrases: StepPhraseKeys?
    /// Green +N from unified diffs / new-file line counts.
    public var additions: Int?
    /// Red −N from unified diffs.
    public var deletions: Int?
    /// Whether `additions` / `deletions` belong in a diff total (runtime `countsInDiff`).
    public var countsInDiff: Bool?
    /// UI-only unified diff (expand). Light open wire strips this; hydrate via fetchMessageDetails.
    public var diff: String?
    /// Dual-channel expand-only lines — never model history.
    public var actions: [String]?
    /// Files this call wrote (runtime `writtenPaths`, sidecars dropped): `artifacts/…`
    /// or absolute paths in the working folder. Source of the created-file cards.
    public var writtenFiles: [String]?
    /// MCP App view of this result (runtime `contracts/mcp-app-meta.ts`); the preserved result body
    /// never reaches the client.
    public var mcpApp: McpAppBinding?
    /// `mark_chapter` row: drawn as a chapter divider, never as a rail step.
    public var chapter: ChapterPresentation?
    /// `suggest_side_task` row: drawn as a side-task card, never as a rail step.
    public var sideTask: SideTaskPresentation?
    /// `draft_email` row: drawn as an editable e-mail card, never as a rail step.
    public var emailDraft: EmailDraftPresentation?
    /// `suggest_followups` row: drawn as chips under the newest turn, never as a rail step.
    public var followUps: FollowUpsPresentation?
    /// `show_places` row: drawn as a map card, never as a rail step.
    public var places: PlacesPresentation?
    /// The typed expand body of a finished tool row; absent means the row has no chevron.
    public var detail: StepDetail?
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    public var outcome: String?
    /// Set on a finished step that did its job and still asks for a look (a test run with failed tests).
    public var tone: StepTone?
    /// The program a shell step runs (`npm`); present while running too.
    public var program: String?

    public init(
        kind: PresentationKind, phase: PresentationPhase, title: String, subtitle: String? = nil,
        summary: String, icon: PresentationIcon, argsPreview: String? = nil, targetPath: String? = nil,
        mcpServer: String? = nil, subAgentId: String? = nil, command: String? = nil, query: String? = nil,
        startedAt: TimeInterval? = nil, completedAt: TimeInterval? = nil, thinkingDurationMs: Int? = nil,
        phrases: StepPhraseKeys? = nil, additions: Int? = nil, deletions: Int? = nil, countsInDiff: Bool? = nil,
        diff: String? = nil, actions: [String]? = nil, writtenFiles: [String]? = nil, mcpApp: McpAppBinding? = nil,
        chapter: ChapterPresentation? = nil, sideTask: SideTaskPresentation? = nil,
        emailDraft: EmailDraftPresentation? = nil, followUps: FollowUpsPresentation? = nil,
        places: PlacesPresentation? = nil, detail: StepDetail? = nil, outcome: String? = nil,
        program: String? = nil, tone: StepTone? = nil
    ) {
        self.kind = kind
        self.phase = phase
        self.title = title
        self.subtitle = subtitle
        self.summary = summary
        self.icon = icon
        self.argsPreview = argsPreview
        self.targetPath = targetPath
        self.mcpServer = mcpServer
        self.subAgentId = subAgentId
        self.command = command
        self.query = query
        self.startedAt = startedAt
        self.completedAt = completedAt
        self.thinkingDurationMs = thinkingDurationMs
        self.phrases = phrases
        self.additions = additions
        self.deletions = deletions
        self.countsInDiff = countsInDiff
        self.diff = diff
        self.actions = actions
        self.writtenFiles = writtenFiles
        self.mcpApp = mcpApp
        self.chapter = chapter
        self.sideTask = sideTask
        self.emailDraft = emailDraft
        self.followUps = followUps
        self.places = places
        self.detail = detail
        self.outcome = outcome
        self.tone = tone
        self.program = program
    }

    public init(from decoder: any Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try c.decode(PresentationKind.self, forKey: .kind)
        phase = try c.decode(PresentationPhase.self, forKey: .phase)
        title = try c.decode(String.self, forKey: .title)
        subtitle = try c.decodeIfPresent(String.self, forKey: .subtitle)
        summary = try c.decode(String.self, forKey: .summary)
        icon = try c.decode(PresentationIcon.self, forKey: .icon)
        argsPreview = try c.decodeIfPresent(String.self, forKey: .argsPreview)
        targetPath = try c.decodeIfPresent(String.self, forKey: .targetPath)
        subAgentId = try c.decodeIfPresent(String.self, forKey: .subAgentId)
        command = try c.decodeIfPresent(String.self, forKey: .command)
        query = try c.decodeIfPresent(String.self, forKey: .query)
        startedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .startedAt)
        completedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .completedAt)
        thinkingDurationMs = try c.decodeIfPresent(Int.self, forKey: .thinkingDurationMs)
        additions = try c.decodeIfPresent(Int.self, forKey: .additions)
        deletions = try c.decodeIfPresent(Int.self, forKey: .deletions)
        diff = try c.decodeIfPresent(String.self, forKey: .diff)
        mcpApp = try c.decodeIfPresent(McpAppBinding.self, forKey: .mcpApp)
        emailDraft = try c.decodeIfPresent(EmailDraftPresentation.self, forKey: .emailDraft)
        detail = try c.decodeIfPresent(StepDetail.self, forKey: .detail)
        outcome = try c.decodeIfPresent(String.self, forKey: .outcome)
        program = try c.decodeIfPresent(String.self, forKey: .program)
        mcpServer = c.lenient(String.self, .mcpServer)
        phrases = c.lenient(StepPhraseKeys.self, .phrases)
        tone = c.lenient(StepTone.self, .tone)
        countsInDiff = c.lenient(Bool.self, .countsInDiff)
        actions = c.lenient([String].self, .actions)
        writtenFiles = c.lenient([String].self, .writtenFiles)
        chapter = c.lenient(ChapterPresentation.self, .chapter)
        sideTask = c.lenient(SideTaskPresentation.self, .sideTask)
        followUps = c.lenient(FollowUpsPresentation.self, .followUps)
        places = c.lenient(PlacesPresentation.self, .places)
    }
}
