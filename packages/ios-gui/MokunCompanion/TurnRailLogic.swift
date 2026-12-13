import Foundation
import MokunGUIKit

// Pure turn-rail logic — duration / diff-stat allowlist, coalesce and the group layout
// (`TurnRailLayout`) live in MokunGUIKit (shared with Mac); the runtime forms the groups.
// The Mac `reconstruct*` path (rebuilds steps from stored messages) is omitted —
// the companion always has `turnPresentation.steps` / `liveTurnPresentation.steps`
// straight off the wire, so no reconstruction is needed.

func formatThoughtDuration(_ ms: Int) -> String {
    ThinkingDurationFormat.formatThought(ms)
}

/// Overlay the cumulative live `streamingReasoning` body onto the latest
/// thinking step. The wire keeps rail steps short (`liveReasoningRailPreview`);
/// live expand reads the accumulated body. Completed thoughts stay completed
/// on the rail — overlay must not require `phase == running`.
func overlayLiveStreamingReasoning(
    _ steps: [TurnStepSnapshot],
    streamingReasoning: String?
) -> [TurnStepSnapshot] {
    let body = displayableReasoningText(streamingReasoning)
    guard !body.isEmpty else { return steps }
    guard let index = steps.lastIndex(where: { $0.kind == .thinking }) else { return steps }
    let current = steps[index]
    let currentBody = displayableReasoningText(current.reasoning)
    if currentBody == body { return steps }
    let inFlight = current.phase == .running || current.phase == .pending
    if !inFlight && body.count < currentBody.count { return steps }
    return steps.enumerated().map { offset, step in
        offset == index ? step.withReasoning(body) : step
    }
}

func presentationIcon(forToolName toolName: String?) -> PresentationIcon {
    let name = toolName?.lowercased() ?? ""
    if name == "workspace_read" || name == "workspace_pwd" || name == "workspace_ls" { return .read }
    if name == "workspace_write" || name == "workspace_create" || name == "workspace_edit"
        || name == "workspace_replace" || name == "workspace_append" { return .write }
    if name.hasPrefix("shell_") { return .terminal }
    if name == "web_search" || name == "deep_research" { return .search }
    if name == "web_fetch" || name == "web_collect" || name == "download_file" { return .web }
    if name.hasPrefix("git") { return .git }
    if name == "create_document" || name == "create_spreadsheet" || name == "create_presentation" { return .document }
    if name.contains("playwright") || name.contains("browser") { return .browser }
    if name == "recall_memories" || name == "extract_memory" { return .memory }
    if name.hasPrefix("mcp") { return .mcp }
    return .tool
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

func buildFilesChangedSummary(from steps: [TurnStepSnapshot]) -> TurnFilesChangedSummary? {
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

func liveRunningSteps(in steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    let toolOwnsSpinner = steps.contains {
        $0.kind == .tool && ($0.phase == .running || $0.phase == .pending)
    }
    return steps.filter {
        guard $0.kind == .tool || $0.kind == .thinking else { return false }
        guard $0.phase == .running || $0.phase == .pending else { return false }
        if toolOwnsSpinner, $0.kind == .thinking { return false }
        return true
    }
}

func collapsedHistorySteps(in steps: [TurnStepSnapshot]) -> [TurnStepSnapshot] {
    steps.filter {
        !(($0.kind == .tool || $0.kind == .thinking)
            && ($0.phase == .running || $0.phase == .pending))
    }
}

/// What the rail projects. A live group keeps its tools in flight so `RailDisplay` can settle them
/// into pulses and bind the thought before one to it; a finished group never shows them.
func railProjectionSteps(in steps: [TurnStepSnapshot], live: Bool) -> [TurnStepSnapshot] {
    droppingFoldedBrowserSteps(
        live
            ? steps.filter { !($0.kind == .thinking && ($0.phase == .running || $0.phase == .pending)) }
            : collapsedHistorySteps(in: steps)
    )
}

/// How long a turn has been working, or worked, from its steps' epoch-millisecond stamps; nil
/// before any step has started.
func turnElapsedMs(_ steps: [TurnStepSnapshot], now: Date = Date()) -> Int? {
    guard let start = steps.compactMap(\.startedAt).min() else { return nil }
    let inFlight = steps.contains { $0.phase == .running || $0.phase == .pending }
    let end = inFlight
        ? now.timeIntervalSince1970 * 1000
        : steps.compactMap { $0.completedAt ?? $0.startedAt }.max() ?? start
    return max(0, Int(end - start))
}

/// True when the collapsed summary already names the thinking time ("Thought for 10s"): the trailing
/// elapsed would repeat a duration, so a finished row shows it only without one.
func railSummaryCarriesDuration(_ steps: [TurnStepSnapshot]) -> Bool {
    ThinkingDurationFormat.totalMs(steps.map(\.asCollapseStep)) >= ThinkingDurationFormat.minDisplayedMs
}

/// A span in milliseconds as `elapsedLabel` words it, never below one second.
func formatTurnElapsed(_ ms: Int) -> String {
    elapsedLabel(seconds: max(1, Int((Double(ms) / 1000).rounded())))
}

/// Elapsed run time as `42s`, `3m 5s`, `1h 2m`: unit letters and spacing follow the UI language.
func elapsedLabel(seconds: Int, locale: Locale = UiFormattingLocale.current()) -> String {
    Duration.seconds(max(0, seconds)).formatted(
        .units(allowed: [.hours, .minutes, .seconds], width: .narrow, maximumUnitCount: 2)
            .locale(locale)
    )
}

/// A finished answer that carries only reasoning (no rail): the reasoning as one completed thinking step,
/// so the transcript folds it into the same rail row instead of drawing a box of its own.
func legacyReasoningSteps(_ reasoning: String?, messageId: String) -> [TurnStepSnapshot]? {
    let body = reasoning?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !body.isEmpty else { return nil }
    return [TurnStepSnapshot(
        id: "reasoning_\(messageId)", kind: .thinking, phase: .completed, title: "", summary: "",
        subtitle: nil, icon: .tool, reasoning: body, toolCallId: nil, toolName: nil, argsPreview: nil,
        startedAt: nil)]
}

// MARK: - Tool row expand body

/// What an opened tool row renders. `.none` means the row has no chevron.
enum TurnToolExpandKind: Equatable {
    case none
    case diff
    /// The sources a research tool cited (`message.citations`).
    case web
    /// The runtime's typed body: failure, facts, checks, list, output, pictures.
    case detail(StepDetail)
}

/// Order: failed → the runtime's failure text; diff; the typed `detail`; the cited sources; else none.
/// `collapsed` is the row's one-line reason or summary, which a body must not merely repeat.
func resolveTurnToolExpandKind(
    step: TurnStepSnapshot,
    message: ChatMessage?,
    collapsed: String?
) -> TurnToolExpandKind {
    guard step.kind == .tool, step.phase != .running, step.phase != .pending else { return .none }
    let detail = message?.presentation?.detail
    if step.phase == .failed || message?.isError == true {
        guard let detail, detailBodyAdds(detail, collapsed: collapsed) else { return .none }
        return .detail(detail)
    }
    let toolName = step.toolName ?? message?.toolName
    let text = message?.text ?? ""
    if ToolDiffPreviewData.parse(
        toolName: toolName, text: text, structuredDiff: message?.presentation?.diff
    ) != nil { return .diff }
    if let detail, detailBodyAdds(detail, collapsed: collapsed) { return .detail(detail) }
    if ToolWebPreviewData.resolve(toolName: toolName, citations: message?.citations) != nil { return .web }
    return .none
}

/// A body earns a chevron only when it carries more than the row's own one-liner.
private func detailBodyAdds(_ detail: StepDetail, collapsed: String?) -> Bool {
    let extras = detail.hasFacts || detail.hasChecks || detail.list != nil || detail.output != nil || !(detail.images ?? []).isEmpty
    if extras || detail.failureTruncated == true { return true }
    guard let failure = detail.failure?.trimmingCharacters(in: .whitespacesAndNewlines),
          !failure.isEmpty else { return false }
    return failure.caseInsensitiveCompare(collapsed ?? "") != .orderedSame
}

/// The runtime's own words for a finished row: subtitle, then summary. An empty summary shows
/// nothing; a shell row's command stays inside its opened body.
func turnToolFinishedCollapsedDetail(step: TurnStepSnapshot) -> String? {
    let title = step.title.trimmingCharacters(in: .whitespacesAndNewlines)
    return [step.subtitle, step.summary].lazy
        .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
        .first { !$0.isEmpty && $0 != title && !$0.hasPrefix("$") && !looksLikeTechnicalDump($0) }
}
