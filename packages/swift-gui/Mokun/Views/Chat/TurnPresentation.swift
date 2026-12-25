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
    let steps: [TurnStepSnapshot]
    let startedAt: TimeInterval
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

/// Rebuild step snapshots from message presentations when turnPresentation is absent.
///
/// Prefer structured `presentation` / `turnPresentation`. Only call
/// this when `turnNeedsLegacyStepReconstruction` is true — glyph-era sessions.
func reconstructTurnSteps(from turn: ConversationTurnPresentation) -> [TurnStepSnapshot] {
    let raw = rawReconstructTurnSteps(from: turn)
    let byId = turnStepsById(raw)
    return TurnStepCoalesce.coalesceThinking(raw.map(\.asRailStep)).compactMap { rail in
        byId[rail.id]?.applyingRailStep(rail)
    }
}

/// True when the turn has tool/thinking material that reconstruct can use.
/// Call only after live + persisted `turnPresentation` are absent.
func turnNeedsLegacyStepReconstruction(from turn: ConversationTurnPresentation) -> Bool {
    for item in turn.items {
        switch item {
        case .workActivity(let presentation):
            for activity in presentation.block.items {
                switch activity {
                case .thinking, .tools:
                    return true
                }
            }
        case .assistant(let presentation):
            if let reasoning = presentation.message.reasoning,
               !reasoning.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                return true
            }
        default:
            continue
        }
    }
    return false
}

private func rawReconstructTurnSteps(from turn: ConversationTurnPresentation) -> [TurnStepSnapshot] {
    var steps: [TurnStepSnapshot] = []
    var seenIds = Set<String>()
    func appendUnique(_ step: TurnStepSnapshot) {
        // The same assistant can appear as workActivity.thinking + .assistant
        // during the live handoff — keep first, never emit duplicate ids.
        guard seenIds.insert(step.id).inserted else { return }
        steps.append(step)
    }
    let items = turn.items
    for (index, item) in items.enumerated() {
        switch item {
        case .workActivity(let presentation):
            for activity in presentation.block.items {
                switch activity {
                case .thinking(let message):
                    if let step = reconstructThinkingStep(from: message) {
                        appendUnique(step)
                    }
                case .tools(let messages):
                    for message in activityMessagesForDisplay(messages) {
                        if let step = reconstructToolStep(from: message) {
                            appendUnique(step)
                        }
                    }
                }
            }
        case .assistant(let presentation):
            // Thinking-only turns have no workActivity — recover from assistant.reasoning
            // when turnPresentation is absent (legacy sessions).
            if let step = reconstructThinkingStep(from: presentation.message) {
                appendUnique(step)
            }
            // Mid-loop narration must stay as .answer steps so explore groups
            // don't merge across the gap (vanish → reappear).
            if turnItemHasToolsAfter(items, from: index),
               let answer = reconstructAnswerStep(from: presentation.message) {
                appendUnique(answer)
            }
        default:
            continue
        }
    }
    return steps
}

private func turnItemHasToolsAfter(_ items: [ChatTimelineItem], from index: Int) -> Bool {
    guard index + 1 < items.count else { return false }
    for item in items[(index + 1)...] {
        switch item {
        case .workActivity(let presentation):
            if presentation.block.items.contains(where: {
                if case .tools = $0 { return true }
                return false
            }) {
                return true
            }
        default:
            continue
        }
    }
    return false
}

private func reconstructAnswerStep(from message: StoreMessage) -> TurnStepSnapshot? {
    let text = message.text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return nil }
    let mp = message.presentation
    if let kind = mp?.kind, kind != .answer {
        return nil
    }
    return TurnStepSnapshot(
        id: "recon_answer_\(message.id)",
        kind: .answer,
        phase: .completed,
        title: mp?.title ?? String(localized: "Answer"),
        summary: mp?.summary ?? text,
        subtitle: nil,
        icon: mp?.icon ?? .tool,
        reasoning: nil,
        toolCallId: nil,
        toolName: nil,
        argsPreview: nil,
        startedAt: mp?.startedAt ?? message.createdAt,
        completedAt: mp?.completedAt ?? message.createdAt
    )
}

private func reconstructThinkingStep(from message: StoreMessage) -> TurnStepSnapshot? {
    let preview = displayableReasoningText(message.reasoning)
    guard !preview.isEmpty else { return nil }
    let mp = message.presentation
    let duration: Int? = {
        if let ms = mp?.thinkingDurationMs, ms > 0 { return ms }
        if let start = mp?.startedAt ?? Optional(message.createdAt),
           let end = mp?.completedAt {
            // startedAt/createdAt/completedAt are all epoch MILLISECONDS
            // (agent-store.ts nextMessageMeta uses Date.now()) — the ×1000
            // here inflated a 6 s thought to "Thought for 100m 0s".
            let ms = Int(max(0, end - start))
            return ms >= 500 ? ms : nil
        }
        return nil
    }()
    return TurnStepSnapshot(
        id: "recon_think_\(message.id)",
        kind: .thinking,
        phase: .completed,
        // Never bake a duration into the title — the group header is the sole
        // owner of thinking time (TurnThinkingDuration).
        title: mp?.title ?? String(localized: "Thought"),
        summary: mp?.summary ?? thinkingPreviewText(preview, limit: 72),
        subtitle: nil,
        icon: mp?.icon ?? .tool,
        reasoning: preview,
        toolCallId: nil,
        toolName: nil,
        argsPreview: nil,
        startedAt: mp?.startedAt ?? message.createdAt,
        completedAt: mp?.completedAt,
        thinkingDurationMs: duration
    )
}

private func reconstructToolStep(from message: StoreMessage) -> TurnStepSnapshot? {
    guard message.isTool || message.toolName != nil else { return nil }
    if let mp = message.presentation {
        let stats = resolveDiffStats(for: message, presentation: mp)
        return TurnStepSnapshot(
            id: "recon_tool_\(message.id)",
            kind: .tool,
            phase: message.isError == true ? .failed : mp.phase,
            title: mp.title,
            summary: mp.summary,
            subtitle: mp.subtitle,
            icon: mp.icon,
            reasoning: nil,
            toolCallId: message.toolCallId,
            toolName: message.toolName,
            argsPreview: mp.argsPreview,
            targetPath: mp.targetPath,
            mcpServer: mp.mcpServer,
            subAgentId: mp.subAgentId,
            command: mp.command,
            startedAt: mp.startedAt ?? message.createdAt,
            completedAt: mp.completedAt,
            thinkingDurationMs: nil,
            additions: stats.additions,
            deletions: stats.deletions,
            actions: mp.actions,
            mcpApp: mp.mcpApp,
            phrases: mp.phrases,
            outcome: mp.outcome,
            program: mp.program,
            countsInDiff: (stats.additions ?? 0) + (stats.deletions ?? 0) > 0 ? true : nil
        )
    }

    // Legacy sessions: derive title/icon from toolName + text (same table as ToolDetailRow).
    let fallback = toolActivityPresentation(for: message)
    let synthetic = MessagePresentation(
        kind: .tool,
        phase: .completed,
        title: fallback.title,
        subtitle: fallback.subtitle,
        summary: fallback.detail,
        icon: presentationIcon(forToolName: message.toolName),
        argsPreview: nil,
        targetPath: nil,
        command: nil,
        query: nil,
        startedAt: nil,
        completedAt: nil,
        thinkingDurationMs: nil
    )
    let stats = DiffStatsPlane.resolveRailStats(for: message, presentation: synthetic)
    return TurnStepSnapshot(
        id: "recon_tool_\(message.id)",
        kind: .tool,
        phase: message.isError == true ? .failed : .completed,
        title: fallback.title,
        summary: fallback.detail,
        subtitle: fallback.subtitle,
        icon: presentationIcon(forToolName: message.toolName),
        reasoning: nil,
        toolCallId: message.toolCallId,
        toolName: message.toolName,
        argsPreview: nil,
        startedAt: message.createdAt,
        completedAt: nil,
        thinkingDurationMs: nil,
        additions: stats.additions,
        deletions: stats.deletions,
        countsInDiff: (stats.additions ?? 0) + (stats.deletions ?? 0) > 0 ? true : nil
    )
}

func presentationIcon(forToolName toolName: String?) -> PresentationIcon {
    legacyFallbackPresentationIcon(for: toolName ?? "")
}

func workActivitySummary(from messages: [StoreMessage]) -> String {
    let structured = messages.compactMap(\.presentation)
    if !structured.isEmpty {
        let titles = structured.map(\.title).filter { !$0.isEmpty }
        if titles.count <= 3 { return titles.joined(separator: " · ") }
        let head = titles.prefix(2).joined(separator: " · ")
        return String(localized: "\(head) · +\(titles.count - 2) more")
    }
    return legacyWorkActivitySummary(from: messages)
}

private func legacyWorkActivitySummary(from messages: [StoreMessage]) -> String {
    var parts: [String] = []
    let thinking = messages.filter { ($0.reasoning?.isEmpty == false) || $0.presentation?.kind == .thinking }.count
    let tools = activityMessagesForDisplay(messages).count
    if thinking > 0 { parts.append(String(localized: "\(thinking) thoughts")) }
    if tools > 0 { parts.append(String(localized: "\(tools) actions")) }
    return parts.joined(separator: " · ")
}

/// Prefer structured presentation stats; legacy text parse only when bodies are local.
/// Owned by `DiffStatsPlane` — do not walk tool text on the open/rail path when deferred.
func resolveDiffStats(
    for message: StoreMessage,
    presentation: MessagePresentation
) -> (additions: Int?, deletions: Int?) {
    DiffStatsPlane.resolveRailStats(for: message, presentation: presentation)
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

private func displayNameForPath(_ path: String) -> String {
    (path as NSString).lastPathComponent
}

/// **Legacy fallback only.** The runtime ships this as
/// `LiveTurnPresentation.filesChanged` — live and finalized alike
/// (`presentation/build-files-changed-summary.ts`). Prefer that; this exists for
/// sessions recorded before the field existed.
func legacyFilesChangedSummary(from steps: [TurnStepSnapshot]) -> TurnFilesChangedSummary? {
    var byPath: [String: (additions: Int, deletions: Int)] = [:]
    var order: [String] = []

    for step in steps {
        guard stepShowsDiffStats(step) else { continue }
        let path = (step.targetPath ?? step.subtitle)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !path.isEmpty else { continue }
        if byPath[path] == nil {
            order.append(path)
            byPath[path] = (0, 0)
        }
        byPath[path]!.additions += step.additions ?? 0
        byPath[path]!.deletions += step.deletions ?? 0
    }

    guard !order.isEmpty else { return nil }
    let files = order.map { path in
        let stats = byPath[path]!
        return TurnFilesChangedFile(
            path: path,
            displayName: displayNameForPath(path),
            additions: stats.additions,
            deletions: stats.deletions
        )
    }
    return TurnFilesChangedSummary(
        files: files,
        totalAdditions: files.reduce(0) { $0 + $1.additions },
        totalDeletions: files.reduce(0) { $0 + $1.deletions }
    )
}
