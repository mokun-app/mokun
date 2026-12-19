import SwiftUI
import MokunGUIKit

/// One beat of a group: a dot on the group's hairline, the thought (a window while it streams, its last two
/// lines after), a wrapping row of chips for the calls it led to, and what those open to. Mid-turn prose never
/// sits in here: the answer segments stay outside the groups.
struct TurnBeatView: View {
    let beat: RailDisplayBeat<TurnStepSnapshot>
    /// The thought streams, or it is the newest one of a live turn: it shows in its window.
    let windowed: Bool
    var live = false
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatToolDensity) private var density
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var choice: Bool?
    @State private var open: Set<String> = []

    init(
        beat: RailDisplayBeat<TurnStepSnapshot>, windowed: Bool, live: Bool = false,
        bodiesDeferred: Bool = false, onNeedHeavyBodies: (() -> Void)? = nil
    ) {
        self.beat = beat
        self.windowed = windowed
        self.live = live
        self.bodiesDeferred = bodiesDeferred
        self.onNeedHeavyBodies = onNeedHeavyBodies
        _choice = State(initialValue: TurnBeatThoughtFold.choice(for: beat.id))
    }

    private var showsThought: Bool { !beat.thought.isEmpty || beat.streaming }
    private var mode: TurnThoughtMode { .resolve(choice: choice, density: density, windowed: windowed) }
    private var points: CGFloat { MokunType.proseMatchedSansSize(fontSize) }

    private func card(_ item: RailDisplayChip<TurnStepSnapshot>) -> BrowserStepCard? {
        item.step.browser?.card.flatMap { $0.drawsAsCard ? $0 : nil }
    }

    var body: some View {
        let bodies = Dictionary(
            beat.chips.map { ($0.id, resolveTurnChipBody($0, index: toolMessageIndex, density: density)) },
            uniquingKeysWith: { first, _ in first }
        )
        let chips = beat.chips.filter { card($0) == nil }
        VStack(alignment: .leading, spacing: 6) {
            if showsThought {
                TurnBeatThought(text: beat.thought, mode: mode, streaming: beat.streaming, toggle: toggleThought)
            }
            if !chips.isEmpty {
                FlowLayout(spacing: 14) {
                    ForEach(chips) { item in
                        TurnBeatCall(
                            item: item, opens: bodies[item.id]?.opens ?? false, isOpen: open.contains(item.id)
                        ) { toggleChip(item.id) }
                            .transition(.opacity)
                    }
                }
                .animation(live && !reduceMotion ? MokunMotion.quick : nil, value: TurnRailKey(count: chips.count, last: chips.last?.id))
            }
            ForEach(chips.filter { open.contains($0.id) }) { item in
                TurnCallBodyView(
                    item: item, content: bodies[item.id] ?? .none,
                    bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies
                )
                .railFadeIn()
            }
            ForEach(beat.chips.filter { !$0.retried.isEmpty }) { item in
                TurnRetryLine(steps: item.retried, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
            }
            ForEach(beat.chips) { item in
                if let card = card(item) { BrowserStepCardView(card: card) }
                mcpApp(item)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .topLeading) { dot }
        .followsRailBodies(
            opening: beat.chips.filter { bodies[$0.id]?.opens ?? false }.map(\.id), into: $open,
            hydrate: bodiesDeferred ? onNeedHeavyBodies : nil
        )
    }

    @ViewBuilder
    private func mcpApp(_ item: RailDisplayChip<TurnStepSnapshot>) -> some View {
        let message = toolMessageIndex.message(forToolCallId: item.step.toolCallId)
        if item.step.kind == .tool, item.step.phase == .completed, let toolCallId = item.step.toolCallId,
           let app = item.step.mcpApp ?? message?.presentation?.mcpApp {
            McpAppInlineCard(toolCallId: toolCallId, binding: app)
        }
    }

    /// On the group's hairline, level with the first line of the beat; it breathes in the accent while the
    /// thought streams.
    private var dot: some View {
        let size = TurnActivityMetrics.beatDot
        let center = showsThought ? 2 + points * 0.725 : MokunControlSize.compactIcon / 2
        return Group {
            if beat.streaming {
                MokunPulseDot(tint: MokunTheme.accent, size: size, style: .breathing)
            } else {
                Circle().fill(MokunTheme.railInk)
            }
        }
        .frame(width: size, height: size)
        .offset(x: TurnActivityMetrics.hairlineInset - TurnActivityMetrics.railIndent - size / 2, y: center - size / 2)
        .accessibilityHidden(true)
    }

    private func toggleThought() {
        let next = mode.clickedChoice
        choice = next
        TurnBeatThoughtFold.remember(next, for: beat.id)
    }

    private func toggleChip(_ id: String) {
        if !open.contains(id), bodiesDeferred { onNeedHeavyBodies?() }
        withTransaction(Transaction(animation: nil)) {
            if open.contains(id) { open.remove(id) } else { open.insert(id) }
        }
    }
}

/// The beats a group shows: the visible ones in order, a live group's older ones behind "N earlier steps".
struct TurnBeatList: View {
    let rail: RailBeatsDisplayProjection<TurnStepSnapshot>
    let isLiveTrailingGroup: Bool
    let revealedAll: Bool
    let revealAll: () -> Void
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if !revealedAll, rail.foldedSteps > 0 {
                TurnFoldedRowsButton(count: rail.foldedSteps, reveal: revealAll)
            }
            ForEach(rail.visibleBeats(revealingAll: revealedAll)) { beat in
                TurnBeatView(
                    beat: beat,
                    windowed: beat.streaming || (isLiveTrailingGroup && beat.id == rail.newestThoughtBeatId),
                    live: isLiveTrailingGroup,
                    bodiesDeferred: bodiesDeferred,
                    onNeedHeavyBodies: onNeedHeavyBodies
                )
                .transition(.opacity)
            }
        }
        .padding(.leading, TurnActivityMetrics.railIndent)
    }
}
