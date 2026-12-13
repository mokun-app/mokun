import SwiftUI
import MokunGUIKit

/// A run row: an edit → check loop on one file, folded into one line that opens to one line per
/// round. A round opens to the bodies of its own steps; a round with retried failures carries a
/// quiet retry line under it.
struct TurnRunRailRow: View {
    let item: RailDisplayRow<TurnStepSnapshot>
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatFontSize) private var fontSize
    @State private var expanded = false
    @State private var hovered = false

    private var run: RailDisplayRun<TurnStepSnapshot>? { item.run }
    private var isRunning: Bool { item.row.phase == .running }
    /// The file, unless the run's title already names it.
    private var targetLabel: String {
        RailRowFacts.resolve(
            title: run?.run.title ?? item.step.displayTitle, detail: run?.run.targetLabel, programs: [],
            outcome: nil, running: false, failed: false, merged: false
        ).detail ?? ""
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                if !expanded, bodiesDeferred { onNeedHeavyBodies?() }
                withTransaction(Transaction(animation: nil)) { expanded.toggle() }
            } label: {
                headerLine.contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .turnRowHover()
            .onHover { hovered = $0 }
            .followsRailBodies($expanded, hydrate: bodiesDeferred ? onNeedHeavyBodies : nil)

            if expanded, let run {
                TurnAlignedRow {
                    Color.clear.frame(width: TurnActivityMetrics.iconSize, height: 1)
                } content: {
                    VStack(alignment: .leading, spacing: 6) {
                        TurnCarriedThoughts(texts: item.thoughts)
                        ForEach(run.rounds) { round in
                            TurnRunRoundLine(round: round, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
                        }
                    }
                    .railFadeIn()
                }
            }
        }
    }

    private var headerLine: some View {
        TurnAlignedRow(disclosure: TurnDisclosure(expanded: expanded, hovered: hovered)) {
            if isRunning {
                TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
            } else {
                MokunSymbolImage(
                    name: presentationSymbolName(.write),
                    pointSize: TurnActivityMetrics.iconSize - 1,
                    weight: .medium
                )
                .foregroundStyle(MokunTheme.railInk)
            }
        } content: {
            HStack(alignment: .center, spacing: 8) {
                title.layoutPriority(1)
                Text(targetLabel)
                    .font(MokunType.chatUi(fontSize))
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(run?.run.targetPath ?? "")
                    .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
                TurnRowCluster(steps: item.members.map(\.asRailStep), wallClock: true, hovered: hovered) {
                    Text(RailRunLabels.edits(run?.run.edits ?? 0))
                        .font(MokunType.chatUi(fontSize))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.railInk)
                        .lineLimit(1)
                }
            }
        }
    }

    @ViewBuilder
    private var title: some View {
        let text = run?.run.title ?? item.step.displayTitle
        if isRunning {
            ActivityShimmeringText(text: text, font: MokunType.chatUi(fontSize), active: true)
        } else {
            Text(text)
                .font(MokunType.chatUi(fontSize))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
        }
    }
}

/// One round of a run: number, what it did, thoughts, the check that closed it.
private struct TurnRunRoundLine: View {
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
            outcome: step.phase == .completed ? step.outcome : nil,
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

/// The program of a shell row as a small monospace tag; `+N` stands for programs past the cap.
struct TurnProgramTags: View {
    let facts: RailRowFacts
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(spacing: 4) {
            ForEach(Array(facts.programs.enumerated()), id: \.offset) { _, program in
                Text(program)
                    .font(MokunType.chatMono(fontSize, offset: -4))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 1)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
                            .fill(MokunTheme.inlineCodeFill)
                    )
            }
            if facts.morePrograms > 0 {
                Text("+\(facts.morePrograms)")
                    .font(MokunType.chatCaption(fontSize))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
            }
        }
        .fixedSize()
    }
}
