import Foundation
import MokunGUIKit

extension TurnStepSnapshot {
    /// The runtime's step title (already in the UI language and phase-aware); a generic
    /// word only for a step that carries none.
    var displayTitle: String {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { return trimmed }
        return isInFlight
            ? String(localized: "Working") : String(localized: "Action")
    }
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
