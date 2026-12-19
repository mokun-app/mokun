import SwiftUI
import MokunGUIKit

/// One beat of a group: a dot on the group's hairline (which breaks around it), the thought (a window while
/// it streams, its last two lines after), a wrapping row of chips for the calls it led to, and what those open
/// to. Mid-turn prose never sits in here: the answer segments stay outside the groups.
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
    @Environment(\.displayScale) private var displayScale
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
                    .overlay(alignment: Alignment(horizontal: .leading, vertical: .lastTextBaseline)) {
                        if followsNewestLine {
                            dot
                                .alignmentGuide(.lastTextBaseline) { _ in dotTopToNewestBaseline }
                                .padding(.leading, dotLeading)
                        }
                    }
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
        .overlay(alignment: .topLeading) {
            if !followsNewestLine {
                dot
                    .padding(.leading, dotLeading)
                    .padding(.top, RailMarkMetrics.pixelAligned(dotCenter - TurnActivityMetrics.beatDot / 2, scale: displayScale))
            }
        }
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

    /// From the beat's top to the middle of its first line's capitals, set in the font that draws that line:
    /// the folded word in the caption face, a whole finished thought in the markdown face (one size under the
    /// thought), every other thought in the UI face. A call row's dot takes the row's middle.
    private var dotCenter: CGFloat {
        if !showsThought { return TurnBeatCall.firstLineMiddle(fontSize: fontSize) }
        let caption = NSFont.systemFont(ofSize: MokunType.chatCaptionPoints(fontSize))
        let ui = NSFont.systemFont(ofSize: points)
        let top = TurnBeatThought.textTop
        switch mode {
        case .hidden: return RailMarkMetrics.capMiddle(caption)
        case _ where beat.thought.isEmpty: return RailMarkMetrics.capMiddle(ui)
        case .full where beat.streaming: return top + RailMarkMetrics.capMiddle(caption)
        case .full: return top + RailMarkMetrics.capMiddle(NSFont.systemFont(ofSize: MokunType.markdownUiPoints(fontSize)))
        case .window, .tail: return top + RailMarkMetrics.capMiddle(ui)
        }
    }

    /// While a thought shows in its window (it streams, or it is the newest of a live turn) the dot stands
    /// beside the window's newest line, where the words appear, on that line's baseline, which SwiftUI knows
    /// for the window's text; the window scrolls its first lines away.
    private var followsNewestLine: Bool { mode == .window && !beat.thought.isEmpty }

    /// On the group's hairline, level with the middle of the beat's first line; it breathes in the accent
    /// while the thought streams. Its edges sit on the pixel grid, so it stays sharp.
    private var dot: some View {
        let size = TurnActivityMetrics.beatDot
        return Group {
            if beat.streaming {
                MokunPulseDot(tint: MokunTheme.accent, size: size, style: .breathing)
            } else {
                Circle().fill(MokunTheme.railInk.opacity(MokunOpacity.dimmed))
            }
        }
        .frame(width: size, height: size)
        .railMark(dy: size / 2, radius: size / 2)
        .accessibilityHidden(true)
    }

    // The dot is placed by padding, not by its own alignment guides: an overlay drops the guides of a view
    // inside an `if`.
    /// From the beat's leading edge to the dot's: the dot's centre on the group's hairline.
    private var dotLeading: CGFloat {
        TurnActivityMetrics.hairlineInset - TurnActivityMetrics.railIndent - TurnActivityMetrics.beatDot / 2
    }

    /// From the live dot's top to the newest line's baseline: the dot centred on that line's capitals.
    private var dotTopToNewestBaseline: CGFloat {
        RailMarkMetrics.pixelAligned(
            TurnActivityMetrics.beatDot / 2 + NSFont.systemFont(ofSize: points).capHeight / 2, scale: displayScale, up: true
        )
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
        VStack(alignment: .leading, spacing: TurnActivityMetrics.beatSpacing) {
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
        // An earlier turn carries each thought cut to a preview: opening its group fetches them whole.
        .onAppear {
            if bodiesDeferred, rail.beats.contains(where: { !$0.thought.isEmpty }) { onNeedHeavyBodies?() }
        }
    }
}

// MARK: - The hairline and its marks

/// Where a dot (or another glyph) sits on a group's hairline: the line breaks around it.
struct RailMark {
    /// The top leading corner of the view that carries the mark.
    let anchor: Anchor<CGPoint>
    /// From that corner down to the mark's centre.
    let dy: CGFloat
    let radius: CGFloat
}

struct RailMarkKey: PreferenceKey {
    static var defaultValue: [RailMark] { [] }

    static func reduce(value: inout [RailMark], nextValue: () -> [RailMark]) {
        value += nextValue()
    }
}

extension View {
    /// Puts a mark of `radius` on the enclosing group's hairline, `dy` below this view's top.
    func railMark(dy: CGFloat, radius: CGFloat) -> some View {
        anchorPreference(key: RailMarkKey.self, value: .topLeading) { [RailMark(anchor: $0, dy: dy, radius: radius)] }
    }

    /// Draws the group's hairline behind this view, broken around the marks inside it, and keeps those
    /// marks from an enclosing group's line.
    func railHairline() -> some View {
        backgroundPreferenceValue(RailMarkKey.self) { marks in
            GeometryReader { proxy in
                let height = proxy.size.height
                let pieces = RailHairline.segments(marks: marks.map { (proxy[$0.anchor].y + $0.dy, $0.radius) }, height: height)
                ForEach(Array(pieces.enumerated()), id: \.offset) { index, piece in
                    RailHairlinePiece(
                        length: piece.upperBound - piece.lowerBound,
                        fades: index == pieces.count - 1 && piece.upperBound >= height
                    )
                    .offset(x: TurnActivityMetrics.hairlineInset - 0.5, y: piece.lowerBound)
                }
            }
            .accessibilityHidden(true)
        }
        .transformPreference(RailMarkKey.self) { $0 = [] }
    }
}

/// One piece of a group's hairline; the piece that runs out at the group's end fades over its last points
/// instead of stopping hard.
private struct RailHairlinePiece: View {
    let length: CGFloat
    let fades: Bool

    var body: some View {
        let fadeStart = max(0, 1 - RailHairline.fadeLength / max(length, 1))
        Capsule()
            .fill(
                fades
                    ? AnyShapeStyle(LinearGradient(
                        stops: [
                            .init(color: MokunTheme.borderSoft, location: 0),
                            .init(color: MokunTheme.borderSoft, location: fadeStart),
                            .init(color: .clear, location: 1)
                        ],
                        startPoint: .top, endPoint: .bottom
                    ))
                    : AnyShapeStyle(MokunTheme.borderSoft)
            )
            .frame(width: 1, height: length)
    }
}

/// The hairline under a group's header glyph: pieces from the top to the bottom that leave a gap above
/// and below every mark, without the stubs too short to read as line.
enum RailHairline {
    /// Clear space between a mark and the line on either side of it.
    static let gap: CGFloat = 5
    /// A piece of line shorter than this is left out.
    static let shortestSegment: CGFloat = 6
    /// The points over which the line runs out below the last beat.
    static let fadeLength: CGFloat = 16

    /// The pieces of line between the marks, top to bottom.
    static func segments(marks: [(y: CGFloat, radius: CGFloat)], height: CGFloat) -> [ClosedRange<CGFloat>] {
        var pieces: [ClosedRange<CGFloat>] = []
        var top: CGFloat = 0
        for mark in marks.sorted(by: { $0.y < $1.y }) {
            let bottom = mark.y - mark.radius - gap
            if bottom - top >= shortestSegment { pieces.append(top...bottom) }
            top = max(top, mark.y + mark.radius + gap)
        }
        if height - top >= shortestSegment { pieces.append(top...height) }
        return pieces
    }
}

/// The measures a mark on the hairline is placed by.
enum RailMarkMetrics {
    static func lineHeight(_ font: NSFont) -> CGFloat { font.ascender - font.descender + font.leading }

    /// From a line's top to the middle of its capitals. SwiftUI text and TextKit both put the first baseline
    /// at TextKit's rounded baseline offset for the font, not at its exact ascender.
    static func capMiddle(_ font: NSFont) -> CGFloat {
        NSLayoutManager().defaultBaselineOffset(for: font) - font.capHeight / 2
    }


    /// On the pixel grid, rounded toward the line's top: an optical centre sits a hair above the geometric one.
    static func pixelAligned(_ value: CGFloat, scale: CGFloat, up: Bool = false) -> CGFloat {
        guard scale > 0 else { return value }
        return (value * scale).rounded(up ? .up : .down) / scale
    }
}
