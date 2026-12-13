import SwiftUI
import MokunGUIKit

/// The "+N more" row of a live group; one tap opens every row for the rest of the turn.
struct TurnFoldedRowsButton: View {
    let count: Int
    let reveal: () -> Void

    var body: some View {
        Button(action: reveal) {
            TurnAlignedRow {
                Image(systemName: "ellipsis")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .railGlyphFrame()
                    .accessibilityHidden(true)
            } content: {
                Text(RailRows.foldedLabel(count))
                    .companionFont(MokunType.railTitle)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .contentTransition(.numericText())
                    .animation(CompanionMotion.quick, value: count)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }
}

// MARK: - The two edges of a rail row: glyph column (left), one trailing cluster (right)

/// A row's disclosure state: drawn as the chevron right after the row's words.
struct TurnDisclosure: Equatable {
    var expanded: Bool
}

/// The hard-left glyph column, the row's words with the disclosure chevron right after them, and the
/// trailing cluster on the right edge: every rail row shares the same glyph and text start X.
struct TurnAlignedRow<Icon: View, Content: View, Trailing: View>: View {
    /// Nil for a row that does not open.
    var disclosure: TurnDisclosure? = nil
    @ViewBuilder var icon: () -> Icon
    /// The row's words; they truncate before the chevron and the trailing cluster do.
    @ViewBuilder var content: () -> Content
    @ViewBuilder var trailing: () -> Trailing
    private let metrics = RailMetrics()
    private var rowHeight: CGFloat { metrics(TurnActivityMetrics.rowMinHeight) }
    private var column: CGFloat { metrics(TurnActivityMetrics.columnWidth) }

    var body: some View {
        HStack(alignment: .top, spacing: TurnActivityMetrics.iconTextGap) {
            icon()
                .frame(width: column, height: rowHeight, alignment: .center)
                .frame(maxHeight: .infinity, alignment: .top)

            HStack(alignment: .center, spacing: CompanionSpace.s6) {
                content()
                if let disclosure {
                    TurnRowChevron(expanded: disclosure.expanded).fixedSize()
                }
                Spacer(minLength: 0)
                trailing()
            }
            .frame(maxWidth: .infinity, minHeight: rowHeight, alignment: .leading)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension TurnAlignedRow where Trailing == EmptyView {
    init(
        disclosure: TurnDisclosure? = nil,
        @ViewBuilder icon: @escaping () -> Icon,
        @ViewBuilder content: @escaping () -> Content
    ) {
        self.init(disclosure: disclosure, icon: icon, content: content, trailing: { EmptyView() })
    }
}

/// The disclosure chevron right after a row's words: in the rail ink, turned down while the row is open.
struct TurnRowChevron: View {
    let expanded: Bool

    var body: some View {
        Image(systemName: "chevron.right")
            .companionFont(MokunType.railChevron)
            .foregroundStyle(MokunTheme.railInk)
            .rotationEffect(.degrees(expanded ? 90 : 0))
            .animation(CompanionMotion.quick, value: expanded)
            .accessibilityHidden(true)
    }
}

/// What a row's trailing cluster says: its facts, and the live clock beside them while a step runs.
/// Right-aligned, so the trailing edge is the same on every row. A settled row's duration is the
/// footer of its opened body (`TurnRowDurationFooter`).
struct TurnRowCluster<Facts: View>: View {
    let steps: [RailStep]
    @ViewBuilder var facts: () -> Facts

    var body: some View {
        HStack(alignment: .center, spacing: CompanionSpace.s8) {
            facts()
            if let since = RailStepDuration.runningSince(steps) {
                TimelineView(.periodic(from: since, by: 1)) { context in
                    let elapsed = Int(context.date.timeIntervalSince(since))
                    if elapsed >= RailStepDuration.minRunningSeconds {
                        Text(elapsedLabel(seconds: elapsed))
                            .companionFont(MokunType.railTitle)
                            .monospacedDigit()
                            .foregroundStyle(MokunTheme.railInk)
                            .lineLimit(1)
                    }
                }
            }
        }
        .fixedSize()
        .layoutPriority(1)
    }
}

/// How long a settled row took: one quiet line at the foot of its opened body.
struct TurnRowDurationFooter: View {
    let steps: [RailStep]
    /// A run reports the time between its first start and last end, not the sum of its steps.
    var wallClock = false

    static func settledSeconds(_ steps: [RailStep], wallClock: Bool) -> Int? {
        guard wallClock else { return RailStepDuration.settledSeconds(steps) }
        guard steps.allSatisfy({ $0.phase != .running && $0.phase != .pending }),
              let start = steps.compactMap(\.startedAt).min(),
              let end = steps.compactMap(\.completedAt).max() else { return nil }
        let ms = max(0, end - start)
        return ms >= Double(ThinkingDurationFormat.minDisplayedMs) ? max(1, Int((ms / 1000).rounded())) : nil
    }

    var body: some View {
        if let seconds = Self.settledSeconds(steps, wallClock: wallClock) {
            Text(elapsedLabel(seconds: seconds))
                .companionFont(MokunType.railTitle)
                .monospacedDigit()
                .foregroundStyle(MokunTheme.railInk)
                .lineLimit(1)
        }
    }
}

// MARK: - Open every body ("Expand all" on a group header)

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

private struct RequestRailBodiesKey: EnvironmentKey {
    static let defaultValue: (@MainActor () -> Void)? = nil
}

extension EnvironmentValues {
    /// Asks for the whole bodies of a rail the wire shipped light (`bodiesDeferred`); nil when it is whole.
    var requestRailBodies: (@MainActor () -> Void)? {
        get { self[RequestRailBodiesKey.self] }
        set { self[RequestRailBodiesKey.self] = newValue }
    }
}

private struct FollowsRailBodies: ViewModifier {
    @Binding var expanded: Bool
    let canOpen: Bool
    @Environment(\.railBodies) private var bodies
    @Environment(\.requestRailBodies) private var requestBodies

    func body(content: Content) -> some View {
        content
            .onAppear { if bodies.open { apply(true) } }
            .onChange(of: bodies) { _, next in apply(next.open) }
            // An opened body shows what it carries; a light rail fetches the whole of it first.
            .onChange(of: expanded) { _, open in if open { requestBodies?() } }
    }

    private func apply(_ open: Bool) {
        let target = open && canOpen
        guard target != expanded else { return }
        withTransaction(Transaction(animation: nil)) { expanded = target }
    }
}

extension View {
    /// A row with an expand body opens and shuts with the group's open-all signal; one without stays as it is.
    /// Opening it asks for the rail's whole bodies (`requestRailBodies`).
    func followsRailBodies(_ expanded: Binding<Bool>, canOpen: Bool = true) -> some View {
        modifier(FollowsRailBodies(expanded: expanded, canOpen: canOpen))
    }
}
