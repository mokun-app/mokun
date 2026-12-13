import SwiftUI
import MokunGUIKit

/// Tool / thinking row of the rail: glyph, verb, detail, the chevron after them when it opens, and the
/// trailing cluster. A row without an expand body is plain content in the rail ink, not a button.
struct TurnCursorStepLine: View {
    let step: TurnStepSnapshot
    var mode: MokunSurfaceMode = .chat
    /// Targets of a merged row; replaces the detail of its latest step.
    var mergedDetail: String? = nil
    /// Reasoning of the thoughts that led up to this tool; opens above its own body.
    var thoughts: [String] = []
    /// Every step a merged row stands for; its expand body opens each one's own body in order.
    var members: [TurnStepSnapshot] = []
    /// Failed steps a later step retried: a quiet "↻ N retries" line under the row.
    var retried: [TurnStepSnapshot] = []
    @Environment(\.toolMessageIndex) private var toolMessages
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.railPlacement) private var placement
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var detailExpanded = false

    private var isRunning: Bool { step.phase == .running || step.phase == .pending }
    private var isFailed: Bool { step.phase == .failed }
    private var isThinking: Bool { step.kind == .thinking }

    private var matchedToolMessage: ChatMessage? { toolMessages.message(for: step) }

    private var verb: String {
        if isThinking {
            if let ms = step.thinkingDurationMs, ms >= 500 { return formatThoughtDuration(ms) }
            if isRunning { return generationIdlePhrase(at: Date(), mode: mode) }
            return String(localized: "Thought briefly")
        }
        return step.displayTitle
    }

    private var failureReason: String {
        matchedToolMessage?.presentation?.detail?.failureHeadline
            ?? turnToolFailureFallback(raw: matchedToolMessage?.text, step: step)
    }

    private var detail: String? {
        if isFailed { return detailExpanded ? nil : failureReason }
        if isThinking {
            guard !detailExpanded else { return nil }
            let preview = thinkingPreviewText(step.reasoning ?? step.summary, limit: 72)
            return preview.isEmpty ? nil : preview
        }
        return mergedDetail ?? turnToolFinishedCollapsedDetail(step: step)
    }

    private var isMerged: Bool { members.count > 1 }

    /// What opening the row shows, resolved once per body: the merged members' bodies or the tool's own.
    private struct ExpandFacts {
        let kind: TurnToolExpandKind
        let memberBodies: [TurnMemberBody]
        let hasDetail: Bool

        /// The body prints the failure itself; the page then does not repeat it above.
        var showsFailure: Bool {
            if case .detail(let detail) = kind { return detail.hasFailure || detail.hasChecks }
            return false
        }
    }

    private var expandFacts: ExpandFacts {
        let bodies = isMerged ? resolveTurnMemberBodies(members, index: toolMessages) : []
        let kind: TurnToolExpandKind = !isMerged && step.kind == .tool
            ? resolveTurnToolExpandKind(
                step: step, message: matchedToolMessage,
                collapsed: isFailed ? failureReason : turnToolFinishedCollapsedDetail(step: step))
            : .none
        let hasDetail: Bool
        if !thoughts.isEmpty {
            hasDetail = true
        } else if isMerged {
            hasDetail = !bodies.isEmpty
        } else if isThinking {
            hasDetail = !(step.reasoning?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "").isEmpty
        } else {
            hasDetail = kind != .none
        }
        return ExpandFacts(kind: kind, memberBodies: bodies, hasDetail: hasDetail)
    }

    private var additions: Int { stepShowsDiffStats(step) ? (step.additions ?? 0) : 0 }
    private var deletions: Int { stepShowsDiffStats(step) ? (step.deletions ?? 0) : 0 }

    /// On the sheet the glyph circle carries the state; the words stay in ink.
    private func verbColor(expandable: Bool) -> Color {
        if placement == .sheet { return CompanionTheme.ink }
        return isFailed ? MokunTheme.danger : expandable ? MokunTheme.inkSecondary : MokunTheme.railInk
    }
    private var detailColor: Color {
        if placement == .sheet { return MokunTheme.inkSecondary }
        return isFailed ? MokunTheme.danger : MokunTheme.railInk
    }

    /// The steps whose time the cluster and the footer report.
    private var timedSteps: [RailStep] { (members.isEmpty ? [step] : members).map(\.asRailStep) }

    private func toggleDetail() {
        Haptics.selection()
        // The transcript's height does not animate for a row body; the body fades in (`railFadeIn`).
        withTransaction(Transaction(animation: nil)) { detailExpanded.toggle() }
    }

    /// What the row prints besides its verb: detail, program chips and outcome, each fact once.
    private var facts: RailRowFacts {
        TurnRailRowFacts.resolve(step: step, members: members, title: verb, detail: detail, running: isRunning)
    }

    private var rowAccessibilityLabel: String {
        TurnRailRowFacts.accessibilityText(title: verb, facts: facts)
    }

    /// Glyph, verb and detail with the disclosure chevron right after them, then the trailing cluster
    /// (program chips, outcome, diff badges, the clock of a running step) on the right edge.
    private func rowLine(expandable: Bool) -> some View {
        TurnAlignedRow(disclosure: expandable ? TurnDisclosure(expanded: detailExpanded) : nil) {
            TurnStepGlyph(step: step)
        } content: {
            HStack(alignment: .center, spacing: CompanionSpace.s8) {
                verbText(expandable: expandable).layoutPriority(1)
                detailCluster
            }
        } trailing: {
            TurnRowCluster(steps: timedSteps) { factsCluster }
                .animation(CompanionMotion.quick, value: facts.outcome)
                .animation(CompanionMotion.quick, value: facts.programs)
        }
    }

    /// The row on the activity sheet: the action's glyph, the verb and its target on one line, the facts at
    /// the trailing edge and a chevron to the step's page. A failure's reason reads under it. At the
    /// accessibility sizes the line breaks: verb, then target and facts, nothing cut short.
    private func sheetLine(opens: Bool) -> some View {
        let wraps = typeSize.isAccessibilitySize
        let sheetFacts = TurnRailRowFacts.resolve(
            step: step, members: members, title: verb, detail: sheetDetail, running: isRunning)
        return HStack(alignment: wraps ? .top : .center, spacing: CompanionSpace.s12) {
            TurnSheetGlyph(step: step)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                if wraps {
                    verbText(expandable: true)
                    sheetDetailText(sheetFacts.detail)
                    sheetFactsCluster(sheetFacts)
                } else {
                    HStack(alignment: .center, spacing: CompanionSpace.s8) {
                        verbText(expandable: true).layoutPriority(1)
                        sheetDetailText(sheetFacts.detail)
                        Spacer(minLength: 0)
                        sheetFactsCluster(sheetFacts)
                    }
                }
                if isFailed, failureReason != sheetFacts.detail {
                    Text(failureReason)
                        .companionFont(MokunType.railDetail)
                        .foregroundStyle(MokunTheme.danger)
                        .lineLimit(wraps ? nil : 2)
                }
                if !retried.isEmpty { TurnRetryLine(steps: retried) }
            }
            if opens {
                Image(systemName: "chevron.right")
                    .companionFont(MokunType.railChevron)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, TurnSheetMetrics.rowVertical)
        .frame(minHeight: OpaqueChromeMetrics.side)
        .contentShape(Rectangle())
    }

    /// The target the sheet row names beside its verb: a merged row's targets, else the step's own; a
    /// failure keeps its target here and its reason on the line below.
    private var sheetDetail: String? {
        guard !isThinking else { return nil }
        return mergedDetail ?? turnToolFinishedCollapsedDetail(step: step)
    }

    @ViewBuilder
    private func sheetDetailText(_ detail: String?) -> some View {
        if let detail {
            Text(detail)
                .companionFont(detailIsMonospace(detail) ? MokunType.railMono : MokunType.railDetail)
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(typeSize.isAccessibilitySize ? nil : 1)
                // One path keeps both ends; a merged row's list keeps its first targets.
                .truncationMode(mergedDetail == nil ? .middle : .tail)
        }
    }

    /// Outcome or diff at the trailing edge, never a duration (the step's page has it); a failure's
    /// outcome in the danger tone.
    private func sheetFactsCluster(_ facts: RailRowFacts) -> some View {
        HStack(alignment: .center, spacing: CompanionSpace.s8) {
            if let outcome = facts.outcome {
                Text(outcome)
                    .companionFont(MokunType.railDetail)
                    .monospacedDigit()
                    .foregroundStyle(isFailed ? MokunTheme.danger : MokunTheme.railInk)
                    .lineLimit(1)
                    .fixedSize()
            }
            if !isFailed {
                DiffStatBadges(additions: additions, deletions: deletions).fixedSize()
            }
        }
        .layoutPriority(1)
    }

    /// The step's page: outcome and time under its title, a failure's reason in full, then its body.
    private func detailPage(_ expand: ExpandFacts) -> some View {
        let seconds = isThinking ? nil : TurnRowDurationFooter.settledSeconds(timedSteps, wallClock: false)
        let status = [facts.outcome, seconds.map { elapsedLabel(seconds: $0) }].compactMap { $0 }
        return TurnStepDetailPage(
            step: step, title: verb, target: sheetDetail, status: status.isEmpty ? nil : status.joined(separator: " · "),
            reason: isFailed && !expand.showsFailure ? failureReason : nil, retried: retried
        ) {
            expandBody(expand)
        }
        .environment(\.toolMessageIndex, toolMessages)
        .environment(\.railPlacement, .sheet)
    }

    private var factsCluster: some View {
        HStack(alignment: .center, spacing: CompanionSpace.s8) {
            if !facts.programs.isEmpty {
                TurnProgramTags(facts: facts).layoutPriority(1).transition(.opacity)
            }
            if let outcome = facts.outcome {
                Text(outcome)
                    .companionFont(MokunType.railDetail)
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

    /// A path, URL or host reads in the monospace face; a failure reason or thought preview never does.
    private func detailIsMonospace(_ detail: String) -> Bool {
        !isFailed && !isThinking && TurnRailRowFacts.detailIsMonospace(detail, step: step, members: members)
    }

    /// The one-line detail with the thought glyph right after it.
    @ViewBuilder
    private var detailCluster: some View {
        if facts.detail != nil || !thoughts.isEmpty {
            HStack(spacing: CompanionSpace.s4) {
                if let detail = facts.detail {
                    Text(detail)
                        .companionFont(detailIsMonospace(detail)
                            ? MokunType.railMono : placement == .sheet ? MokunType.railDetail : MokunType.railTitle)
                        .foregroundStyle(detailColor)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                // Squeezed by a long verb, only the detail truncates; the thought glyph keeps its width.
                if !thoughts.isEmpty { TurnThoughtGlyph().fixedSize() }
            }
        }
    }

    @ViewBuilder
    private func verbText(expandable: Bool) -> some View {
        if isRunning, isThinking {
            TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                ActivityShimmeringText(
                    text: generationIdlePhrase(at: context.date, mode: mode),
                    font: MokunType.railTitle,
                    active: !reduceMotion
                )
            }
        } else if isRunning {
            ActivityShimmeringText(
                text: verb,
                font: MokunType.railTitle,
                active: !reduceMotion
            )
        } else {
            Text(verb)
                .companionFont(MokunType.railTitle)
                .foregroundStyle(verbColor(expandable: expandable))
                .lineLimit(1)
        }
    }

    var body: some View {
        let expand = expandFacts
        if placement == .sheet {
            sheetBody(expand)
        } else {
            transcriptBody(expand)
        }
    }

    @ViewBuilder
    private func sheetBody(_ expand: ExpandFacts) -> some View {
        if expand.hasDetail {
            NavigationLink { detailPage(expand) } label: { sheetLine(opens: true) }
                .buttonStyle(.plain)
                .accessibilityLabel(rowAccessibilityLabel)
        } else {
            sheetLine(opens: false).accessibilityElement(children: .ignore).accessibilityLabel(rowAccessibilityLabel)
        }
    }

    /// What opening the row shows: the thoughts that led to it, then the merged members' bodies, the
    /// reasoning or the tool's own body.
    @ViewBuilder
    private func expandBody(_ expand: ExpandFacts) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            TurnCarriedThoughts(texts: thoughts)
            if isMerged {
                TurnMemberBodies(bodies: expand.memberBodies)
            } else if isThinking, let reasoning = step.reasoning, !reasoning.isEmpty {
                TurnThinkingExpandedDetail(reasoning: reasoning)
            } else if step.kind == .tool, expand.kind != .none {
                TurnToolStepDetail(step: step, message: matchedToolMessage, expandKind: expand.kind)
            }
        }
    }

    private func transcriptBody(_ expand: ExpandFacts) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            // A row without an expand body is plain content, not a disabled button.
            if expand.hasDetail {
                Button(action: toggleDetail) {
                    rowLine(expandable: true).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(rowAccessibilityLabel)
                .accessibilityValue(detailExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
                .followsRailBodies($detailExpanded)
            } else {
                rowLine(expandable: false).accessibilityElement(children: .ignore).accessibilityLabel(rowAccessibilityLabel)
            }

            if !retried.isEmpty {
                TurnRetryLine(steps: retried).turnRailTextColumn()
            }

            if detailExpanded, expand.hasDetail {
                TurnAlignedRow {
                    Color.clear.railGlyphSpacer()
                } content: {
                    VStack(alignment: .leading, spacing: CompanionSpace.s6) {
                        expandBody(expand)
                        // A thought's time is its title already.
                        if !isThinking { TurnRowDurationFooter(steps: timedSteps) }
                    }
                    .railFadeIn()
                }
            }

            if step.kind == .tool, step.phase == .completed,
               (step.mcpApp ?? matchedToolMessage?.presentation?.mcpApp) != nil {
                TurnAlignedRow {
                    Color.clear.railGlyphSpacer()
                } content: {
                    Label("Interactive view — open this chat on your \(HostKind.current.name)", systemImage: "macwindow")
                        .companionFont(MokunType.railDetail)
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
        }
    }
}
