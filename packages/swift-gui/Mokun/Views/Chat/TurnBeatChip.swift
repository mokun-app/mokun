import SwiftUI
import MokunGUIKit

/// What a chip opens to under its beat; `none` for a chip that has nothing more to say.
enum TurnChipBody {
    case none
    case step(TurnToolRowPolicy, StoreMessage?)
    case members([TurnMemberBody])
    case run(RailDisplayRun<TurnStepSnapshot>)
    case agent

    var opens: Bool {
        if case .none = self { return false }
        return true
    }
}

func resolveTurnChipBody(
    _ item: RailDisplayChip<TurnStepSnapshot>, index: ChatToolMessageIndex, density: ChatToolDensity
) -> TurnChipBody {
    switch item.chip.kind {
    case .agent:
        return .agent
    case .run:
        return item.run.map(TurnChipBody.run) ?? .none
    case .tool, .explore:
        if item.members.count > 1 {
            let bodies = resolveTurnMemberBodies(item.members, index: index, density: density)
            return bodies.isEmpty ? .none : .members(bodies)
        }
        let message = index.message(forToolCallId: item.step.toolCallId)
        let policy = resolveTurnToolRowPolicy(step: item.step, message: message, density: density)
        return policy.isExpandable ? .step(policy, message) : .none
    }
}

/// A chip's body: the step's own expand content, the bodies of its members, the rounds of a run or the
/// record of an agent.
struct TurnCallBodyView: View {
    let item: RailDisplayChip<TurnStepSnapshot>
    let content: TurnChipBody
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil

    var body: some View {
        switch content {
        case .none:
            EmptyView()
        case .step(let policy, let message):
            TurnToolStepExpandedContent(
                step: item.step, message: message, expandKind: policy.expandKind,
                bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies
            )
        case .members(let bodies):
            TurnMemberBodies(bodies: bodies, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
        case .run(let run):
            TurnRunRounds(run: run, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
        case .agent:
            TurnAgentRunRecord(item: item)
        }
    }
}

/// One call (or several folded into one) of a beat: quiet text with glyph, verb, targets and the one fact it has.
/// A chip with a body is a button that opens it under the beat.
struct TurnBeatCall: View {
    let item: RailDisplayChip<TurnStepSnapshot>
    let opens: Bool
    let isOpen: Bool
    let toggle: () -> Void
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.railTargetsInCodeFace) private var targetsInCodeFace

    private var chip: RailChip { item.chip }

    /// From the call's top to the middle of its row, where its glyph and text are centred.
    static func firstLineMiddle(fontSize: Double) -> CGFloat {
        let font = NSFont.systemFont(ofSize: MokunType.chatCaptionPoints(fontSize))
        return max(TurnActivityMetrics.rowMinHeight, RailMarkMetrics.lineHeight(font)) / 2
    }
    private var running: Bool { chip.phase == .running }
    private var failed: Bool { chip.phase == .failed }

    /// What the chip prints besides its glyph.
    private struct Words {
        var title: String
        var target: String?
        var targetIsMono = false
        var outcome: String?
        var diff: (additions: Int, deletions: Int)?
    }

    private var symbol: String {
        if failed { return "xmark" }
        if chip.phase == .cancelled { return "circle.slash" }
        switch chip.kind {
        case .agent: return MokunSymbol.robot
        case .explore: return presentationSymbolName(.read)
        case .run: return presentationSymbolName(.write)
        case .tool: return presentationSymbolName(item.step.icon)
        }
    }

    private var words: Words {
        switch chip.kind {
        case .agent: return agentWords
        case .run: return runWords
        case .tool, .explore: return toolWords
        }
    }

    private var agentWords: Words {
        let record = TurnAgentRunRecord.record(of: item, in: toolMessageIndex.runs)?.subAgentRun
        guard let record else {
            return Words(title: String(localized: "Sub-agent"), target: item.step.subtitle?.nilIfEmpty)
        }
        return Words(title: record.name)
    }

    private var runWords: Words {
        let run = item.run?.run
        let title = run?.title ?? item.step.displayTitle
        let target = RailRowFacts.resolve(
            title: title, detail: run?.targetLabel, programs: [], outcome: nil, running: false, failed: false, merged: false
        ).detail
        return Words(title: title, target: target, targetIsMono: true, outcome: RailRunLabels.edits(run?.edits ?? 0))
    }

    private var toolWords: Words {
        var title = item.step.displayTitle
        if chip.kind == .tool, chip.count > 1, chip.targets.isEmpty {
            title = TurnStepCoalesce.repeatedTitle(title, count: chip.count)
        }
        let target = chip.targetsDetail
        let facts = TurnRailRowFacts.resolve(
            step: item.step, members: item.members, title: title, detail: target, running: running
        )
        let additions = stepShowsDiffStats(item.step) ? (item.step.additions ?? 0) : 0
        let deletions = stepShowsDiffStats(item.step) ? (item.step.deletions ?? 0) : 0
        return Words(
            title: title, target: target,
            targetIsMono: target.map { TurnRailRowFacts.detailIsMonospace($0, step: item.step, members: item.members) } ?? false,
            outcome: facts.outcome,
            diff: failed || (additions == 0 && deletions == 0) ? nil : (additions, deletions)
        )
    }

    var body: some View {
        let words = words
        let label = ([words.title] + [words.target, words.outcome].compactMap { $0 }).joined(separator: ", ")
        if opens {
            Button(action: toggle) { face(words) }
                .buttonStyle(.plain)
                .accessibilityLabel(label)
                .accessibilityValue(isOpen ? String(localized: "Expanded") : String(localized: "Collapsed"))
        } else {
            face(words).accessibilityElement(children: .ignore).accessibilityLabel(label)
        }
    }

    /// Quiet text, no capsule: glyph, verb, target and the one fact in rail ink; the hover plate of every
    /// rail row shows under the pointer, a failure is in danger ink, a running call shimmers.
    private func face(_ words: Words) -> some View {
        let ink = failed ? MokunTheme.danger : MokunTheme.railInk
        let glyphInk = item.step.tone == .warning ? MokunTheme.warning : ink
        return HStack(spacing: 6) {
            MokunSymbolImage(name: symbol, pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(glyphInk)
                .accessibilityHidden(true)
            if running {
                ActivityShimmeringText(text: words.title, font: MokunType.chatCaption(fontSize), active: !reduceMotion)
            } else {
                Text(words.title)
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(failed ? MokunTheme.danger : MokunTheme.railInk)
                    .lineLimit(1)
            }
            if let target = words.target {
                Text(target)
                    .font(
                        words.targetIsMono && targetsInCodeFace
                            ? MokunType.chatMono(fontSize, offset: -3) : MokunType.chatCaption(fontSize)
                    )
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            if let outcome = words.outcome {
                Text(outcome)
                    .font(MokunType.chatCaption(fontSize))
                    .monospacedDigit()
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .fixedSize()
            }
            if let diff = words.diff {
                DiffStatBadges(additions: diff.additions, deletions: diff.deletions, font: MokunType.chatCaption(fontSize))
                    .fixedSize()
            }
        }
        .frame(minHeight: TurnActivityMetrics.rowMinHeight)
        .contentShape(Rectangle())
        .turnRowHover()
        .help([words.title, words.target].compactMap { $0 }.joined(separator: " "))
    }
}

extension EnvironmentValues {
    /// A call names its files and hosts in the code face where they are code, in a code project; in a chat
    /// they are words like the rest of the row.
    @Entry var railTargetsInCodeFace = true
}
