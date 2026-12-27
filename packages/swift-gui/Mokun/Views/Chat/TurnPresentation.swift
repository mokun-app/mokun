import Foundation
import MokunGUIKit

enum PresentationPhase: String, Codable {
    case pending, running, completed, failed, cancelled
}

enum PresentationKind: String, Codable {
    case thinking, tool, answer
}

enum PresentationIcon: String, Codable {
    case read, write, terminal, web, search, git, document, browser, memory, mcp, image, tool
}

struct MessagePresentation: Codable, Hashable {
    let kind: PresentationKind
    let phase: PresentationPhase
    let title: String
    let subtitle: String?
    let summary: String
    let icon: PresentationIcon
    let argsPreview: String?
    let targetPath: String?
    /// MCP tools: the display name of the owning server.
    var mcpServer: String? = nil
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    var subAgentId: String? = nil
    let command: String?
    let query: String?
    let startedAt: TimeInterval?
    let completedAt: TimeInterval?
    let thinkingDurationMs: Int?
    /// Catalog keys behind `title` (see `StepPhraseKeys`).
    var phrases: StepPhraseKeys? = nil
    /// Cursor/Claude-style green +N from unified diffs / new-file line counts.
    var additions: Int? = nil
    /// Cursor/Claude-style red −N from unified diffs.
    var deletions: Int? = nil
    /// Whether `additions` / `deletions` belong in a diff total (runtime `countsInDiff`).
    var countsInDiff: Bool? = nil
    /// UI-only unified diff (expand). Light open wire strips this; hydrate via fetchMessageDetails.
    var diff: String? = nil
    /// Dual-channel expand-only lines — never model history (TokenRing `displayActions`).
    var actions: [String]? = nil
    /// Files this call wrote (runtime `writtenPaths`, sidecars dropped): `artifacts/…`
    /// or absolute paths in the working folder. Source of the created-file cards.
    var writtenFiles: [String]? = nil
    /// MCP App view of this result (runtime `contracts/mcp-app-meta.ts`); the page comes
    /// from `getMcpAppView`. The preserved result body never reaches the client.
    var mcpApp: McpAppBinding? = nil
    /// `mark_chapter` row: drawn as a chapter divider, never as a rail step.
    var chapter: ChapterPresentation? = nil
    /// `suggest_side_task` row: drawn as a side-task card, never as a rail step.
    var sideTask: SideTaskPresentation? = nil
    /// `draft_email` row: drawn as an editable e-mail card, never as a rail step.
    var emailDraft: EmailDraftPresentation? = nil
    /// `suggest_followups` row: drawn as chips under the newest turn, never as a rail step.
    var followUps: FollowUpsPresentation? = nil
    /// `show_places` row: drawn as a map card, never as a rail step.
    var places: PlacesPresentation? = nil
    /// The typed expand body of a finished tool row; absent means the row has no chevron.
    var detail: StepDetail? = nil
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    var outcome: String? = nil
    /// The program a shell step runs (`npm`); present while running too.
    var program: String? = nil
}

/// A completed MCP tool step with an inline view (`ui://` resource). Clients
/// render it through the runtime's host page (`McpAppInlineCard`).
struct McpAppBinding: Codable, Hashable {
    let serverId: String
    let toolName: String
    let resourceUri: String
}

struct TurnStepSnapshot: Codable, Identifiable, Hashable {
    let id: String
    let kind: PresentationKind
    let phase: PresentationPhase
    let title: String
    let summary: String
    let subtitle: String?
    let icon: PresentationIcon
    let reasoning: String?
    let toolCallId: String?
    let toolName: String?
    let argsPreview: String?
    var targetPath: String? = nil
    /// MCP tools: the display name of the owning server (runtime `mcpServer`).
    var mcpServer: String? = nil
    /// Sub-agent tools (`spawn_subagent` / `subagent_task`): the run's agentId.
    var subAgentId: String? = nil
    /// Absolute file a running step reads or writes (runtime `resolve-step-target.ts`); live-only.
    var resolvedPath: String? = nil
    /// `"write"` when the step writes `resolvedPath`, `"read"` when it only reads it; a string so an unknown value never fails the step.
    var resolvedAccess: String? = nil
    /// Shell command body — shown on expand only (collapsed rail stays Running/Ran).
    var command: String? = nil
    let startedAt: TimeInterval?
    var completedAt: TimeInterval? = nil
    var thinkingDurationMs: Int? = nil
    var additions: Int? = nil
    var deletions: Int? = nil
    /// UI-only unified diff — light wire strips; expand restores via fetchTurnDetails.
    var diff: String? = nil
    /// Expand-only action lines from dual-channel tool results.
    var actions: [String]? = nil
    /// What a running tool does right now (runtime `display-catalog/tool-progress.ts`); live-only.
    var activity: String? = nil
    /// The last lines a running tool printed so far (runtime `liveOutputTail`); live-only.
    var liveOutput: String? = nil
    /// Completed MCP tool step with an inline view — see `McpAppBinding`.
    var mcpApp: McpAppBinding? = nil
    /// The page a running write step is drafting (live-only); the Design preview shows it.
    var designDraft: DesignDraftStep? = nil
    /// Catalog keys behind `title` (see `StepPhraseKeys`).
    var phrases: StepPhraseKeys? = nil
    /// `browser` steps: the page, its picture and the card the stretch folds into.
    var browser: BrowserStepFacts? = nil
    /// Short result phrase of a finished step ("8 results"), localized on the wire.
    var outcome: String? = nil
    /// The program a shell step runs (`npm`); present while running too.
    var program: String? = nil
    /// `answer` steps: the transcript message whose prose the rail paints (runtime `messageId`).
    var messageId: String? = nil
    /// Whether this step's `additions` / `deletions` belong in a diff total (runtime `countsInDiff`); sum the steps that carry it, never decide which write.
    var countsInDiff: Bool? = nil

    var titleKey: String? { phrases?.title?.key }

    /// The runtime's step title (already in the UI language and phase-aware); a generic
    /// word only for a step that carries none.
    var displayTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }
        return isInFlight
            ? String(localized: "Working") : String(localized: "Action")
    }
}

struct TurnFilesChangedFile: Codable, Identifiable, Hashable {
    let path: String
    let displayName: String
    let additions: Int
    let deletions: Int

    var id: String { path }
}

struct TurnFilesChangedSummary: Codable, Hashable {
    let files: [TurnFilesChangedFile]
    let totalAdditions: Int
    let totalDeletions: Int

    var fileCount: Int { files.count }
}

/// One created-file card under the answer, as the runtime lists it (`TurnDeliverableFile`):
/// `path` is a chat ref or an absolute path, `kind` one of html / pdf / document /
/// presentation / spreadsheet / image / archive.
struct TurnDeliverableFile: Codable, Hashable {
    let path: String
    let displayName: String
    let kind: String
}

struct LiveTurnPresentation: Codable, Hashable {
    let turnId: String
    var steps: [TurnStepSnapshot]
    var startedAt: TimeInterval
    var collapseSummary: String? = nil
    /// The runtime's step groups (`build-turn-groups.ts`): membership, fold and header text.
    var groups: [TurnGroup]? = nil
    var filesChanged: TurnFilesChangedSummary? = nil
    /// Created-file cards the finished turn shows under its answer.
    var deliverableFiles: [TurnDeliverableFile]? = nil
    /// Wire-only: runtime truncated step bodies for open. Expand must call `fetchTurnDetails`.
    var bodiesDeferred: Bool? = nil
}

func presentationSymbolName(_ icon: PresentationIcon) -> String {
    switch icon {
    case .read: return "doc.text.magnifyingglass"
    case .write: return "pencil.line"
    case .terminal: return "terminal"
    case .web: return "globe"
    case .search: return "magnifyingglass"
    case .git: return "arrow.triangle.branch"
    case .document: return "doc.richtext"
    case .browser: return "safari"
    case .memory: return "brain"
    case .mcp: return MokunSymbol.mcp
    case .image: return "photo"
    case .tool: return "gearshape"
    }
}

// `formatThoughtDuration` lives in TurnThinkingDuration.swift — the single
// owner of thinking-duration math and formatting.

/// The last full body each live thought streamed, by step id; the oldest are forgotten first.
@MainActor
final class LiveThoughtMemory {
    static let shared = LiveThoughtMemory()
    private var bodies: [String: String] = [:]
    private var order: [String] = []
    private let capacity = 32

    func body(for id: String) -> String? { bodies[id] }

    func remember(_ body: String, for id: String) {
        if bodies.updateValue(body, forKey: id) == nil {
            order.append(id)
            if order.count > capacity { bodies.removeValue(forKey: order.removeFirst()) }
        }
    }
}

/// Overlay the cumulative live `streamingReasoning` body onto the latest
/// thinking step. The wire keeps rail steps short (`liveReasoningRailPreview`);
/// full prose arrives via `streamingReasoning` / `streamingReasoningAppend`.
///
/// LiveTurnTracker leaves a thought `completed` once it has been (no
/// Thought↔Thinking flicker), so live expand must not require `phase == running`.
///
/// Once the answer starts the stream is gone, while the wire still carries the finished thought's short
/// preview until the turn's bodies are fetched: `memory` keeps the last full body each thought streamed.
@MainActor
func overlayLiveStreamingReasoning(
    _ steps: [TurnStepSnapshot],
    streamingReasoning: String?,
    memory: LiveThoughtMemory = .shared
) -> [TurnStepSnapshot] {
    guard let index = steps.lastIndex(where: { $0.kind == .thinking }) else { return steps }
    let current = steps[index]
    let currentBody = displayableReasoningText(current.reasoning)
    let streamed = displayableReasoningText(streamingReasoning)
    let body = streamed.isEmpty ? (memory.body(for: current.id) ?? "") : streamed
    guard !body.isEmpty else { return steps }
    if !streamed.isEmpty { memory.remember(streamed, for: current.id) }
    if currentBody == body { return steps }
    let inFlight = current.phase == .running || current.phase == .pending
    // Don't replace an already stamped full episode with a shorter new stream
    // that hasn't opened its own thinking step yet.
    if !inFlight && body.utf8.count < currentBody.utf8.count { return steps }
    return steps.enumerated().map { offset, step in
        offset == index ? step.withReasoning(body) : step
    }
}

/// What a hydrated snapshot is valid for: the steps and their phases. A step that settles or a
/// new one changes it, so bodies fetched mid-run are fetched again.
func turnRailSignature(_ steps: [TurnStepSnapshot]) -> String {
    steps.map { "\($0.id):\($0.phase.rawValue)" }.joined(separator: "|")
}

/// Index steps by id without trapping on duplicates.
func turnStepsById(_ steps: [TurnStepSnapshot]) -> [String: TurnStepSnapshot] {
    Dictionary(steps.map { ($0.id, $0) }, uniquingKeysWith: { _, latest in latest })
}

/// Turn-Fidelity hydrate must enrich the rail, never shrink it.
///
/// `fetchTurnDetails` can return a different snapshot (first assistant's
/// partial turn, decode-lossy disk copy). Replacing `hydratedSteps` wholesale
/// dropped every tool group and left a lone Thought row — the expand-blank class.
func mergeHydratedTurnSteps(
    light: [TurnStepSnapshot],
    heavy: [TurnStepSnapshot]
) -> [TurnStepSnapshot] {
    if light.isEmpty { return heavy }
    if heavy.isEmpty { return light }

    let lightIds = Set(light.map(\.id))
    let heavyIds = Set(heavy.map(\.id))
    if lightIds.isDisjoint(with: heavyIds) {
        let lightTools = light.filter { $0.kind == .tool || $0.kind == .answer }.count
        let heavyTools = heavy.filter { $0.kind == .tool || $0.kind == .answer }.count
        return heavyTools >= lightTools ? heavy : light
    }

    let heavyById = turnStepsById(heavy)
    var seen = Set<String>()
    var merged: [TurnStepSnapshot] = []
    merged.reserveCapacity(light.count + heavy.count)
    for step in light {
        seen.insert(step.id)
        if let full = heavyById[step.id] {
            merged.append(preferHydratedStep(light: step, heavy: full))
        } else {
            merged.append(step)
        }
    }
    for step in heavy where seen.insert(step.id).inserted {
        merged.append(step)
    }
    return merged
}

private func preferHydratedStep(light: TurnStepSnapshot, heavy: TurnStepSnapshot) -> TurnStepSnapshot {
    var next = heavy
    if displayableReasoningText(heavy.reasoning).count < displayableReasoningText(light.reasoning).count {
        next = next.withReasoning(displayableReasoningText(light.reasoning))
    }
    if (next.actions?.isEmpty ?? true), let actions = light.actions, !actions.isEmpty {
        next.actions = actions
    }
    if (next.diff?.isEmpty ?? true), let diff = light.diff, !diff.isEmpty {
        next.diff = diff
    }
    if (next.command?.isEmpty ?? true), let command = light.command, !command.isEmpty {
        next.command = command
    }
    if next.mcpApp == nil { next.mcpApp = light.mcpApp }
    if next.outcome == nil { next.outcome = light.outcome }
    if next.program == nil { next.program = light.program }
    return next
}

extension MessagePresentation {
    /// The +/− a row shows: the runtime's counts, only where they belong in a diff total.
    var diffStats: (additions: Int?, deletions: Int?) {
        countsInDiff == true ? (additions, deletions) : (nil, nil)
    }
}

func stepShowsDiffStats(_ step: TurnStepSnapshot) -> Bool {
    step.countsInDiff == true
}

func aggregateDiffStats(from steps: [TurnStepSnapshot]) -> (additions: Int, deletions: Int) {
    let eligible = steps.filter(stepShowsDiffStats)
    let additions = eligible.compactMap(\.additions).reduce(0, +)
    let deletions = eligible.compactMap(\.deletions).reduce(0, +)
    return (additions, deletions)
}
