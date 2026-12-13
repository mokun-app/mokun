import SwiftUI
import MokunGUIKit

/// Quiet hover feedback for a rail row that opens. Plain rows never use it.
private struct TurnRowHover: ViewModifier {
    @State private var isHovered = false

    func body(content: Content) -> some View {
        content
            .onHover { isHovered = $0 }
            .background {
                RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                    .fill(isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : .clear)
                    .padding(.horizontal, -6)
                    .padding(.vertical, -2)
            }
            .animation(MokunMotion.quick, value: isHovered)
    }
}

extension View {
    func turnRowHover() -> some View { modifier(TurnRowHover()) }
}

/// Tool/thinking row with icon column; plain-language failures. A row with an expand body is
/// a button (gutter chevron + hover); a row without one is plain content: rail-ink title, default pointer.
struct TurnCursorStepLine: View {
    let step: TurnStepSnapshot
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    /// Finished-turn light projection — expand detail must hydrate first.
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    /// Targets of a merged row ("a, b +2"); replaces the step's own one-line detail.
    var mergedDetail: String? = nil
    /// Reasoning of the thoughts that led up to this tool; opens above its own body.
    var thoughts: [String] = []
    /// Every step a merged row stands for; its expand body opens each one's own body in order.
    var members: [TurnStepSnapshot] = []
    /// Failed steps a later step retried: a quiet "↻ N retries" line under the row.
    var retried: [TurnStepSnapshot] = []
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatToolDensity) private var density
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var detailExpanded = false
    @State private var hovered = false

    private var isRunning: Bool {
        // Thinking with a stamped completedAt is past-tense even if phase flaps.
        if isThinking, step.completedAt != nil { return false }
        return step.isInFlight
    }
    private var isFailed: Bool { step.phase == .failed }
    private var isThinking: Bool { step.kind == .thinking }

    private var matchedToolMessage: StoreMessage? {
        toolMessageIndex.message(forToolCallId: step.toolCallId)
    }

    private var rowPolicy: TurnToolRowPolicy {
        resolveTurnToolRowPolicy(
            step: step,
            message: matchedToolMessage,
            density: density
        )
    }

    private var verb: String {
        if isThinking {
            // No per-step duration here. The group header owns the running
            // TOTAL (TurnThinkingDuration) — printing a per-step time as well
            // made the rail flip between "9s" and the newest thought's own time.
            return isRunning ? String(localized: "Thinking…") : String(localized: "Thought")
        }
        return step.displayTitle
    }

    private var additions: Int {
        stepShowsDiffStats(step) ? (step.additions ?? 0) : 0
    }
    private var deletions: Int {
        stepShowsDiffStats(step) ? (step.deletions ?? 0) : 0
    }

    private func verbColor(expandable: Bool) -> Color {
        isFailed ? MokunTheme.danger : expandable ? MokunTheme.inkSecondary : MokunTheme.railInk
    }
    private var detailColor: Color { isFailed ? MokunTheme.danger : MokunTheme.railInk }

    var body: some View {
        // Resolved once per body: the policy parses tool output / reasoning and
        // was re-derived for every detail, chevron and expand check.
        let policy = rowPolicy
        let memberBodies = resolveTurnMemberBodies(members, index: toolMessageIndex, density: density)
        let merged = members.count > 1
        let expandable = !thoughts.isEmpty || (merged ? !memberBodies.isEmpty : policy.isExpandable)
        VStack(alignment: .leading, spacing: 6) {
            headerLine(policy: policy, expandable: expandable)
                .followsRailBodies(
                    $detailExpanded, canOpen: expandable, hydrate: bodiesDeferred ? onNeedHeavyBodies : nil
                )

            if !retried.isEmpty {
                TurnRetryLine(steps: retried, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
                    .turnRailTextColumn()
            }

            if detailExpanded, expandable {
                TurnAlignedRow {
                    Color.clear
                        .frame(width: TurnActivityMetrics.iconSize, height: 1)
                } content: {
                    VStack(alignment: .leading, spacing: 6) {
                        TurnCarriedThoughts(texts: thoughts)
                        if merged {
                            TurnMemberBodies(
                                bodies: memberBodies,
                                bodiesDeferred: bodiesDeferred,
                                onNeedHeavyBodies: onNeedHeavyBodies
                            )
                        } else if policy.isExpandable {
                            TurnToolStepExpandedContent(
                                step: step,
                                message: matchedToolMessage,
                                expandKind: policy.expandKind,
                                bodiesDeferred: bodiesDeferred,
                                onNeedHeavyBodies: onNeedHeavyBodies
                            )
                        }
                    }
                    .railFadeIn()
                }
            }

            if step.kind == .tool, step.phase == .completed, let toolCallId = step.toolCallId,
               let app = step.mcpApp ?? matchedToolMessage?.presentation?.mcpApp {
                TurnAlignedRow {
                    Color.clear
                        .frame(width: TurnActivityMetrics.iconSize, height: 1)
                } content: {
                    McpAppInlineCard(toolCallId: toolCallId, binding: app)
                }
            }
        }
    }

    private func toggleDetail() {
        let next = !detailExpanded
        if next, bodiesDeferred {
            onNeedHeavyBodies?()
        }
        withTransaction(Transaction(animation: nil)) {
            detailExpanded = next
        }
    }

    @ViewBuilder
    private func headerLine(policy: TurnToolRowPolicy, expandable: Bool) -> some View {
        // A merged row keeps its targets open above the bodies of its members.
        let facts = TurnRailRowFacts.resolve(
            step: step, members: members, title: verb,
            detail: mergedDetail ?? (detailExpanded ? nil : policy.collapsedDetail), running: isRunning
        )
        let label = TurnRailRowFacts.accessibilityText(title: verb, facts: facts)
        let line = rowLine(facts: facts, expandable: expandable)
            .onHover { hovered = $0 }
        if expandable {
            Button(action: toggleDetail) {
                line.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(label)
            .accessibilityValue(detailExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .turnRowHover()
        } else {
            line.accessibilityElement(children: .ignore).accessibilityLabel(label).pointerStyle(.default)
        }
    }

    /// Disclosure gutter, glyph, verb, detail and the trailing cluster (program chips, outcome, diff badges;
    /// the duration under the pointer). The flexible middle keeps the cluster on the trailing edge.
    private func rowLine(facts: RailRowFacts, expandable: Bool) -> some View {
        TurnAlignedRow(disclosure: expandable ? TurnDisclosure(expanded: detailExpanded, hovered: hovered) : nil) {
            TurnStepGlyph(step: step)
        } content: {
            HStack(alignment: .center, spacing: 8) {
                verbText(expandable: expandable).layoutPriority(1)

                detailCluster(facts.detail)

                TurnRowCluster(steps: timedSteps, hovered: hovered) { factsCluster(facts) }
            }
            // The outcome and the program chip of a step that settles fade in; nothing else moves.
            .animation(MokunMotion.quick, value: facts.outcome)
            .animation(MokunMotion.quick, value: facts.programs)
        }
    }

    private func factsCluster(_ facts: RailRowFacts) -> some View {
        HStack(alignment: .center, spacing: 8) {
            if !facts.programs.isEmpty {
                TurnProgramTags(facts: facts)
                    .layoutPriority(1)
                    .transition(.opacity)
            }

            if let outcome = facts.outcome {
                Text(outcome)
                    .font(MokunType.chatCaption(fontSize))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .fixedSize()
                    .layoutPriority(1)
                    .transition(.opacity)
            }

            if !isFailed {
                DiffStatBadges(additions: additions, deletions: deletions)
                    .fixedSize()
                    .layoutPriority(1)
            }
        }
    }

    /// The one-line detail; the flexible slot keeps the cluster on the trailing edge.
    /// Thoughts carried by the row open in its expand body, so the line itself stays the tool's.
    @ViewBuilder
    private func detailCluster(_ detail: String?) -> some View {
        if let detail {
            Text(detail)
                .font(TurnRailRowFacts.detailIsMonospace(detail, step: step, members: members)
                    ? MokunType.chatMono(fontSize, offset: -3) : MokunType.chatUi(fontSize))
                .foregroundStyle(detailColor)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        } else {
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private func verbText(expandable: Bool) -> some View {
        if isRunning {
            // A running thinking / tool row shimmers itself — it IS the pulse.
            ActivityShimmeringText(
                text: verb,
                font: MokunType.chatUi(fontSize),
                active: !reduceMotion
            )
            .transition(.identity)
        } else {
            Text(verb)
                .font(MokunType.chatUi(fontSize))
                .foregroundStyle(verbColor(expandable: expandable))
                .lineLimit(1)
                .transition(.identity)
        }
    }

    /// The steps whose time the cluster reports. A thought carries only its own measured time.
    private var timedSteps: [RailStep] {
        isThinking ? [thoughtTimingStep(step.thinkingDurationMs ?? 0)] : (members.isEmpty ? [step] : members).map(\.asRailStep)
    }

    /// A finished thought as a one-step span so the cluster formats it like a tool.
    private func thoughtTimingStep(_ ms: Int) -> RailStep {
        var timing = step.asRailStep
        guard !isRunning, ms >= ThinkingDurationFormat.minDisplayedMs else {
            timing.startedAt = nil
            return timing
        }
        timing.startedAt = 0
        timing.completedAt = Double(ms)
        return timing
    }
}

struct TurnLiveStatusBare: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var phrase: String {
        switch status {
        case .activeTool(_, let label):
            return label
        case .compacting:
            return String(localized: "Compacting context…")
        case .waitingProvider:
            return String(localized: "Waiting for provider…")
        case .awaitingPermission:
            return String(localized: "Waiting for your approval…")
        case .awaitingInput:
            return String(localized: "Waiting for your input…")
        case .whimsicalIdle, .composing:
            return generationIdlePhrase(at: Date(), mode: mode, submitTopic: submitTopic)
        default:
            return String(localized: "Working…")
        }
    }

    private var usesIdlePhrase: Bool {
        switch status {
        case .whimsicalIdle, .composing: return true
        default: return false
        }
    }

    var body: some View {
        Group {
            if usesIdlePhrase {
                TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                    ActivityShimmeringText(
                        text: generationIdlePhrase(
                            at: context.date,
                            mode: mode,
                            submitTopic: submitTopic
                        ),
                        font: MokunType.chatUi(fontSize),
                        active: !reduceMotion
                    )
                }
            } else {
                ActivityShimmeringText(
                    text: phrase,
                    font: MokunType.chatUi(fontSize),
                    active: !reduceMotion
                )
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentTransition(.opacity)
    }
}

/// Thoughts a tool / agent / run row carries, drawn as a thought: the standalone thought row's
/// glyph and label as one header, then each text in order. `showsGlyph` is off where the row
/// already paints the glyph in its own gutter.
struct TurnCarriedThoughts: View {
    let texts: [String]
    var showsGlyph = true
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        if !texts.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .center, spacing: 6) {
                    if showsGlyph {
                        Image(systemName: "brain")
                            .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                            .foregroundStyle(MokunTheme.railInk)
                            .accessibilityHidden(true)
                    }
                    Text("Thought")
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.railInk)
                }
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(Array(texts.enumerated()), id: \.offset) { _, text in
                        TurnThinkingExpandedDetailPublic(reasoning: text, caption: true)
                    }
                }
                .padding(.leading, showsGlyph ? TurnActivityMetrics.iconSize + 6 : 0)
            }
        }
    }
}

struct TurnThinkingExpandedDetailPublic: View {
    let reasoning: String
    /// Live windows change every patch: skip the parse caches for them.
    var isLive = false
    /// Caption size: a thought opened under a tool row reads as a note, not as a row of its own.
    var caption = false
    @Environment(\.chatFontSize) private var fontSize
    @State private var showsFullThought = false

    /// Finished thoughts past this render their newest part first; a 100k-char
    /// selectable `Text` otherwise lays out in full on every mount.
    private static let collapsedFinishedCharacters = 12_000

    private var truncatedStart: String.Index? {
        guard !isLive, !showsFullThought,
              reasoning.utf8.count > Self.collapsedFinishedCharacters,
              let start = reasoning.index(
                reasoning.endIndex,
                offsetBy: -Self.collapsedFinishedCharacters,
                limitedBy: reasoning.startIndex
              ) else { return nil }
        return snappedWindowStart(in: reasoning, from: start)
    }

    var body: some View {
        let start = truncatedStart
        VStack(alignment: .leading, spacing: 6) {
            if start != nil {
                Button("Show full thought") { showsFullThought = true }
                    .buttonStyle(.plain)
                    .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                    .foregroundStyle(MokunTheme.accent)
            }
            thoughtText(start.map { String(reasoning[$0...]) } ?? reasoning)
        }
    }

    @ViewBuilder
    private func thoughtText(_ text: String) -> some View {
        if isLive {
            Text(LiveThoughtViewport.plainText(text))
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.railInk)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 2)
                .padding(.bottom, 4)
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            markdownThought(text)
        }
    }

    private func markdownThought(_ text: String) -> some View {
        MarkdownText(text, stripXml: false, cachesParse: true)
            .font(caption ? MokunType.chatCaption(fontSize) : MokunType.chatUi(fontSize))
            .foregroundStyle(MokunTheme.railInk)
            .environment(\.markdownProseForeground, MokunTheme.railInk)
            .environment(\.markdownProseItalic, false)
            .markdownPreferUiFont(true)
            .textSelection(.enabled)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.top, 2)
            .padding(.bottom, 4)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
