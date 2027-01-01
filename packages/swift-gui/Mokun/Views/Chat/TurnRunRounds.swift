import SwiftUI
import MokunGUIKit

/// What a run chip opens to: one line per round of the edit → check loop. A round opens to the bodies
/// of its own steps; a round with retried failures carries a quiet retry line under it.
struct TurnRunRounds: View {
    let run: RailDisplayRun<TurnStepSnapshot>
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(run.rounds) { round in
                TurnRunRoundLine(round: round, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
            }
        }
    }
}

/// One round of a run: number, what it did, thoughts, the check that closed it.
struct TurnRunRoundLine: View {
    let round: RailDisplayRun<TurnStepSnapshot>.Round
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatToolDensity) private var density
    @State private var expanded = false

    private var bodies: [TurnMemberBody] {
        let retried = Set(round.retried.map(\.id))
        return round.steps.compactMap { step in
            guard !retried.contains(step.id) else { return nil }
            let message = toolMessageIndex.message(forToolCallId: step.toolCallId)
            let policy = resolveTurnToolRowPolicy(step: step, message: message, density: density)
            return policy.isExpandable ? TurnMemberBody(step: step, message: message, policy: policy) : nil
        }
    }

    var body: some View {
        let shown = bodies
        VStack(alignment: .leading, spacing: 4) {
            // A round without bodies is plain text: a disabled plain button would dim the whole line.
            if shown.isEmpty {
                line
            } else {
                Button {
                    if !expanded, bodiesDeferred { onNeedHeavyBodies?() }
                    withTransaction(Transaction(animation: nil)) { expanded.toggle() }
                } label: {
                    line.contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
                .followsRailBodies($expanded, hydrate: bodiesDeferred ? onNeedHeavyBodies : nil)
            }

            if !round.retried.isEmpty {
                TurnRetryLine(
                    steps: round.retried, showsReason: true,
                    bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies
                )
                .turnRailTextColumn()
            }
            if expanded, !shown.isEmpty {
                TurnMemberBodies(bodies: shown, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
                    .turnRailTextColumn()
                    .railFadeIn()
            }
        }
    }

    private var line: some View {
        HStack(alignment: .center, spacing: 8) {
            Text("\(round.number)")
                .monospacedDigit()
                .frame(width: 14, alignment: .trailing)
            Text(RailRunLabels.roundSummary(round.round))
                .lineLimit(1)
            if round.round.thoughts > 0 {
                HStack(spacing: 4) {
                    Image(systemName: "brain").accessibilityHidden(true)
                    Text("\(round.round.thoughts)").monospacedDigit()
                }
            }
            Spacer(minLength: 0)
            if round.round.checked {
                HStack(spacing: 4) {
                    Image(systemName: "checkmark").accessibilityHidden(true)
                    Text(RailRunLabels.checkLabel(round.steps)).lineLimit(1)
                    if let ms = round.round.checkMs, ms >= ThinkingDurationFormat.minDisplayedMs {
                        Text(elapsedLabel(seconds: max(1, Int((Double(ms) / 1000).rounded())))).monospacedDigit()
                    }
                }
            }
        }
        .font(MokunType.chatCaption(fontSize))
        .foregroundStyle(MokunTheme.railInk)
    }
}

/// How a rail row sets its facts: the snapshot feeds `RailRowFacts` (one rule for the title, detail,
/// program chips and outcome), plus the monospace rule for paths and hosts.
enum TurnRailRowFacts {
    static func resolve(
        step: TurnStepSnapshot, members: [TurnStepSnapshot], title: String, detail: String?, running: Bool
    ) -> RailRowFacts {
        RailRowFacts.resolve(
            title: title, detail: detail,
            programs: (members.isEmpty ? [step] : members).compactMap(\.program),
            outcome: step.phase == .completed || step.phase == .cancelled ? step.outcome : nil,
            running: running, failed: step.phase == .failed, merged: members.count > 1
        )
    }

    /// A detail that is a file path (the step carries one) or a URL / host reads in the monospace face.
    static func detailIsMonospace(_ detail: String, step: TurnStepSnapshot, members: [TurnStepSnapshot]) -> Bool {
        let sources = members.isEmpty ? [step] : members
        if sources.allSatisfy({ !($0.targetPath ?? "").isEmpty }) { return true }
        return looksLikeUrlOrHost(detail)
    }

    static func looksLikeUrlOrHost(_ text: String) -> Bool {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !value.isEmpty, !value.contains(where: \.isWhitespace) else { return false }
        if let url = URL(string: value), let scheme = url.scheme?.lowercased(),
           scheme == "http" || scheme == "https", url.host != nil { return true }
        return value.range(
            of: #"^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(:\d+)?(/\S*)?$"#, options: .regularExpression
        ) != nil
    }

    /// One combined VoiceOver sentence: title, detail, program, outcome.
    static func accessibilityText(title: String, facts: RailRowFacts) -> String {
        ([title] + [facts.detail].compactMap { $0 } + facts.programs + [facts.outcome].compactMap { $0 })
            .joined(separator: ", ")
    }
}
