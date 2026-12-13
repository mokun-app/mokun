import SwiftUI
import MokunGUIKit

/// The "+N more" row of a live group; one click opens every row for the rest of the turn.
struct TurnFoldedRowsButton: View {
    let count: Int
    let reveal: () -> Void
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        Button(action: reveal) {
            TurnAlignedRow {
                Image(systemName: "ellipsis")
                    .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                    .foregroundStyle(MokunTheme.railInk)
                    .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
                    .accessibilityHidden(true)
            } content: {
                Text(RailRows.foldedLabel(count))
                    .font(MokunType.chatUi(fontSize))
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .contentTransition(.numericText())
                    .animation(MokunMotion.quick, value: count)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .turnRowHover()
    }
}

// MARK: - The two edges of a rail row: disclosure gutter (left), one trailing cluster (right)

/// The disclosure chevron in a row's left gutter: faint at rest, full under the pointer and while open.
struct TurnRowChevron: View {
    let expanded: Bool
    let hovered: Bool

    var body: some View {
        Image(systemName: "chevron.right")
            .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
            .foregroundStyle(MokunTheme.railInk)
            .rotationEffect(.degrees(expanded ? 90 : 0))
            .opacity(hovered || expanded ? 1 : MokunOpacity.faint)
            .animation(MokunMotion.standard, value: expanded)
            .animation(MokunMotion.quick, value: hovered)
            .accessibilityHidden(true)
    }
}

/// What a row's trailing cluster says: its facts, and how long its steps took. The duration takes the
/// facts' place under the pointer; a running step shows its clock beside them. Right-aligned, so the
/// trailing edge never moves.
struct TurnRowCluster<Facts: View>: View {
    let steps: [RailStep]
    /// A run reports the time between its first start and last end, not the sum of its steps.
    var wallClock = false
    /// The pointer is on the row.
    var hovered: Bool
    @ViewBuilder var facts: () -> Facts
    @Environment(\.chatFontSize) private var fontSize

    private var settled: Int? {
        guard wallClock else { return RailStepDuration.settledSeconds(steps) }
        guard steps.allSatisfy({ $0.phase != .running && $0.phase != .pending }),
              let start = steps.compactMap(\.startedAt).min(),
              let end = steps.compactMap(\.completedAt).max() else { return nil }
        let ms = max(0, end - start)
        return ms >= Double(ThinkingDurationFormat.minDisplayedMs) ? max(1, Int((ms / 1000).rounded())) : nil
    }

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            ZStack(alignment: .trailing) {
                facts().opacity(settled != nil && hovered ? 0 : 1)
                if let seconds = settled {
                    label(seconds)
                        .opacity(hovered ? 1 : 0)
                        .accessibilityHidden(true)
                }
            }
            if settled == nil, let since = RailStepDuration.runningSince(steps) {
                TimelineView(.periodic(from: since, by: 1)) { context in
                    let elapsed = Int(context.date.timeIntervalSince(since))
                    if elapsed >= RailStepDuration.minRunningSeconds { label(elapsed) }
                }
            }
        }
        .animation(MokunMotion.quick, value: hovered)
        .fixedSize()
        .layoutPriority(1)
    }

    private func label(_ seconds: Int) -> some View {
        Text(elapsedLabel(seconds: seconds))
            .font(MokunType.chatUi(fontSize))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.railInk)
            .lineLimit(1)
    }
}

// MARK: - Open every body (⌥-click on a group header)

/// One signal from a group header to the rows under it: `open` says whether every row that has an
/// expand body shows it; `generation` makes a repeat of the same value a new signal.
struct RailBodies: Equatable {
    var generation = 0
    var open = false
}

private struct RailBodiesKey: EnvironmentKey { static let defaultValue = RailBodies() }

extension EnvironmentValues {
    var railBodies: RailBodies {
        get { self[RailBodiesKey.self] }
        set { self[RailBodiesKey.self] = newValue }
    }
}

private struct FollowsRailBodies: ViewModifier {
    @Binding var expanded: Bool
    let canOpen: Bool
    let hydrate: (() -> Void)?
    @Environment(\.railBodies) private var bodies

    func body(content: Content) -> some View {
        content
            .onAppear { if bodies.open { apply(true) } }
            .onChange(of: bodies) { _, next in apply(next.open) }
    }

    private func apply(_ open: Bool) {
        let target = open && canOpen
        guard target != expanded else { return }
        if target { hydrate?() }
        withTransaction(Transaction(animation: nil)) { expanded = target }
    }
}

extension View {
    /// A row with an expand body opens and shuts with the group's open-all signal; one without stays as it is.
    func followsRailBodies(_ expanded: Binding<Bool>, canOpen: Bool = true, hydrate: (() -> Void)? = nil) -> some View {
        modifier(FollowsRailBodies(expanded: expanded, canOpen: canOpen, hydrate: hydrate))
    }
}

// MARK: - Rail motion (T6): the helpers every rail view animates through

/// The cheap animation key of a list that changes by appending and folding: its length, its last
/// id and a count that moves with it, instead of an array of every id allocated per body.
struct TurnRailKey: Equatable {
    let count: Int
    let last: String?
    var extra = 0
}

/// A group body opens and folds by its height: the layout reports `progress` of its content's
/// height, so the header does not move and the hairline grows with the rows.
private struct RailRevealLayout: Layout {
    var progress: CGFloat
    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let content = subviews.first else { return .zero }
        let size = content.sizeThatFits(proposal)
        return CGSize(width: size.width, height: size.height * progress)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        subviews.first?.place(
            at: bounds.origin, anchor: .topLeading,
            proposal: ProposedViewSize(width: bounds.width, height: nil)
        )
    }
}

/// Height reveal + opacity in `standard` (the animation comes from the caller's transaction).
struct RailReveal: Transition {
    func body(content: Content, phase: TransitionPhase) -> some View {
        RailRevealLayout(progress: phase.isIdentity ? 1 : 0) {
            content
                .opacity(phase.isIdentity ? 1 : 0)
        }
        // Clipped only while it moves: a settled body keeps its hover plates past the column.
        .mask(Rectangle().padding(phase.isIdentity ? -24 : 0))
    }
}

private struct RailFadeIn: ViewModifier {
    @State private var shown = false

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .onAppear {
                guard !shown else { return }
                withAnimation(MokunMotion.quick) { shown = true }
            }
    }
}

extension View {
    /// The content of a row body fades in on appearance; its layout is not animated (the transcript
    /// scroll anchoring depends on that).
    func railFadeIn() -> some View { modifier(RailFadeIn()) }
}

/// Once a second while a shut group's thought runs, a single entry otherwise: the header is the
/// same `TimelineView` either way, so toggling or ending the thought never swaps its view identity.
struct TurnHeaderClock: TimelineSchedule {
    let ticking: Bool

    func entries(from start: Date, mode: Mode) -> AnySequence<Date> {
        ticking
            ? AnySequence(sequence(first: start) { $0.addingTimeInterval(1) })
            : AnySequence([start])
    }
}
