import SwiftUI
import MokunGUIKit

/// A run row: an edit → check loop on one file, folded into one line that opens to one line per
/// round. A round opens to the bodies of its own steps; a round with retried failures carries a
/// quiet retry line under it.
struct TurnRunRailRow: View {
    /// The run the group's header describes; nil when the group carries none for this chip.
    let run: TurnGroup.Run?
    /// Every step of the run's chip, in order.
    let members: [TurnStepSnapshot]
    let isRunning: Bool
    /// Steps the run's rounds name, and the ones a later step retried.
    let rounds: [TurnRunRound]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var expanded = false

    /// The file, unless the run's title already names it.
    private var targetLabel: String {
        RailRowFacts.resolve(
            title: run?.title ?? members.last?.displayTitle ?? "", detail: run?.targetLabel, programs: [],
            outcome: nil, running: false, failed: false, merged: false
        ).detail ?? ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            Button {
                Haptics.selection()
                withTransaction(Transaction(animation: nil)) { expanded.toggle() }
            } label: {
                headerLine.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .followsRailBodies($expanded)

            if expanded, run != nil {
                TurnAlignedRow {
                    Color.clear.railGlyphSpacer()
                } content: {
                    VStack(alignment: .leading, spacing: CompanionSpace.s6) {
                        ForEach(rounds) { TurnRunRoundLine(round: $0) }
                        TurnRowDurationFooter(steps: members.map(\.asRailStep), wallClock: true)
                    }
                    .railFadeIn()
                }
            }
        }
    }

    private var headerLine: some View {
        TurnAlignedRow(disclosure: TurnDisclosure(expanded: expanded)) {
            if isRunning {
                TurnRunningDot()
            } else {
                Image(systemName: presentationSymbolName(.write))
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        } content: {
            HStack(alignment: .center, spacing: CompanionSpace.s8) {
                title.layoutPriority(1)
                Text(targetLabel)
                    .companionFont(MokunType.railTitle)
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
        } trailing: {
            TurnRowCluster(steps: members.map(\.asRailStep)) {
                Text(RailRunLabels.edits(run?.edits ?? 0))
                    .companionFont(MokunType.railTitle)
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .animation(CompanionMotion.quick, value: run?.edits)
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
            }
        }
    }

    @ViewBuilder
    private var title: some View {
        let text = run?.title ?? members.last?.displayTitle ?? ""
        if isRunning {
            ActivityShimmeringText(text: text, font: MokunType.railTitle, active: !reduceMotion)
        } else {
            Text(text)
                .companionFont(MokunType.railTitle)
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
        }
    }
}

/// One round of a run: the wire round plus the snapshots of its steps that are present.
struct TurnRunRound: Identifiable {
    /// 1-based, as the round is numbered on screen.
    let number: Int
    let round: TurnGroup.Run.Round
    let steps: [TurnStepSnapshot]
    /// Steps of the round that failed and were retried (also in `steps`).
    let retried: [TurnStepSnapshot]

    var id: Int { number }

    static func rounds(of run: TurnGroup.Run, steps: [String: TurnStepSnapshot], recovered: Set<String>) -> [TurnRunRound] {
        run.rounds.enumerated().map { offset, round in
            let present = round.stepIds.compactMap { steps[$0] }
            return TurnRunRound(
                number: offset + 1, round: round, steps: present, retried: present.filter { recovered.contains($0.id) })
        }
    }
}

/// One round of a run: number, what it did, thoughts, the check that closed it.
private struct TurnRunRoundLine: View {
    let round: TurnRunRound
    @Environment(\.toolMessageIndex) private var toolMessages
    @State private var expanded = false

    private var bodies: [TurnMemberBody] {
        let retried = Set(round.retried.map(\.id))
        return resolveStepBodies(round.steps.filter { !retried.contains($0.id) }, index: toolMessages)
    }

    var body: some View {
        let shown = bodies
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            if shown.isEmpty {
                line.accessibilityElement(children: .combine)
            } else {
                Button {
                    Haptics.selection()
                    withTransaction(Transaction(animation: nil)) { expanded.toggle() }
                } label: {
                    line.contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
                .followsRailBodies($expanded)
            }

            if !round.retried.isEmpty {
                TurnRetryLine(steps: round.retried, showsReason: true)
            }
            if expanded, !shown.isEmpty {
                TurnMemberBodies(bodies: shown).railFadeIn()
            }
        }
    }

    private var line: some View {
        HStack(alignment: .center, spacing: CompanionSpace.s8) {
            Text("\(round.number)")
                .monospacedDigit()
                .frame(width: CompanionIconSize.control, alignment: .trailing)
            Text(RailRunLabels.roundSummary(round.round))
                .lineLimit(1)
            if round.round.thoughts > 0 {
                HStack(spacing: CompanionSpace.s4) {
                    Image(systemName: "brain").accessibilityHidden(true)
                    Text("\(round.round.thoughts)").monospacedDigit()
                }
            }
            Spacer(minLength: 0)
            if round.round.checked {
                HStack(spacing: CompanionSpace.s4) {
                    Image(systemName: "checkmark").accessibilityHidden(true)
                    Text(RailRunLabels.checkLabel(round.steps)).lineLimit(1)
                    if let ms = round.round.checkMs, ms >= ThinkingDurationFormat.minDisplayedMs {
                        Text(formatTurnElapsed(ms)).monospacedDigit()
                    }
                }
            }
        }
        .companionFont(MokunType.railDetail)
        .foregroundStyle(MokunTheme.inkMuted)
    }
}

/// The quiet "↻ N retries" line under the row (or run round) that followed failed steps a later
/// step retried with success. Warning tone, never danger: nothing is left broken. Opening it shows
/// each failed step's own detail.
struct TurnRetryLine: View {
    let steps: [TurnStepSnapshot]
    /// A run round names the first failure on the line itself; a plain row keeps it in the expand.
    var showsReason = false
    @Environment(\.toolMessageIndex) private var toolMessages
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var expanded = false

    private func reason(_ step: TurnStepSnapshot, message msg: ChatMessage?) -> String? {
        msg?.presentation?.detail?.failureHeadline ?? turnToolFailureFallback(raw: msg?.text, step: step)
    }

    private func reason(_ step: TurnStepSnapshot) -> String? {
        reason(step, message: toolMessages.message(for: step))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            Button {
                Haptics.selection()
                withTransaction(Transaction(animation: nil)) { expanded.toggle() }
            } label: {
                HStack(spacing: CompanionSpace.s4) {
                    Image(systemName: "arrow.clockwise")
                        .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                        .accessibilityHidden(true)
                    Text(RailRunLabels.retries(steps.count))
                    if showsReason, let first = steps.lazy.compactMap({ reason($0) }).first {
                        Text(verbatim: "– \(first)").lineLimit(1).truncationMode(.tail)
                    }
                    Spacer(minLength: 0)
                }
                .companionFont(MokunType.railDetail)
                .foregroundStyle(MokunTheme.warning)
                .railRowMinHeight()
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .followsRailBodies($expanded)

            if expanded {
                ForEach(steps) { step in
                    VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                        let message = toolMessages.message(for: step)
                        let reason = reason(step, message: message)
                        if let reason {
                            Text(reason)
                                .companionFont(MokunType.railDetail)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .textSelection(.enabled)
                        }
                        let kind = resolveTurnToolExpandKind(step: step, message: message, collapsed: reason)
                        if kind != .none {
                            TurnToolStepDetail(step: step, message: message, expandKind: kind)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    /// Indents content under a rail row's text column (past the icon column).
    func turnRailTextColumn() -> some View {
        TurnAlignedRow {
            Color.clear.railGlyphSpacer()
        } content: {
            self
        }
    }
}
