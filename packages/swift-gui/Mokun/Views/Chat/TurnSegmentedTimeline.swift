import SwiftUI
import MokunGUIKit

/// Cursor-style turn rail: collapsed tool batches + plain answers, hard-left aligned icons.
///
/// The rail paints the in-turn history plus the live thought. It never paints the
/// bottom pulse or the running tool rows — `ConversationTurnChrome` owns both, below
/// the streaming answer.
struct TurnSegmentedTimeline: View, Equatable {
    let steps: [TurnStepSnapshot]
    /// The runtime's step groups for `steps` (`LiveTurnPresentation.groups`).
    var groups: [TurnGroup] = []
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var isLive: Bool = false
    /// Finished-turn light projection — expand must hydrate full bodies first.
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    /// Value inputs only: the callbacks are rebuilt by every parent body but act
    /// on the same service, so a re-run parent keeps an unchanged rail as it is
    /// (`.equatable()` at the call site).
    nonisolated static func == (lhs: TurnSegmentedTimeline, rhs: TurnSegmentedTimeline) -> Bool {
        lhs.steps == rhs.steps
            && lhs.groups == rhs.groups
            && lhs.mode == rhs.mode
            && lhs.submitTopic == rhs.submitTopic
            && lhs.isLive == rhs.isLive
            && lhs.bodiesDeferred == rhs.bodiesDeferred
    }

    var body: some View {
        // Laid out once per body: the ForEach, the identity key and each
        // segment's "is last" check must not rebuild it.
        let segments = TurnRailLayout.segments(
            steps: steps, groups: groups, id: \.id, isAnswer: { $0.kind == .answer }
        )
        let lastIndex = segments.count - 1
        VStack(alignment: .leading, spacing: TurnActivityMetrics.groupSpacing) {
            ForEach(Array(segments.enumerated()), id: \.element.id) { index, segment in
                segmentView(segment: segment, isLast: index == lastIndex)
                    .transition(isLive ? .mokunAppear : .identity)
            }
        }
        .padding(.leading, ChatGutter.rowHorizontal)
        .padding(.trailing, 10)
        .markdownPreferUiFont(true)
        // Animate segment-level inserts only while live — a finished-turn
        // remount must not fade every rail to opacity 0 (expand → height
        // change would otherwise inherit this animation).
        // Structural key: changes only when a segment is added / removed /
        // reordered, never on intra-segment content patches. Segment ids are
        // sticky (anchored on the group's first step).
        .animation(
            (reduceMotion || !isLive) ? nil : MokunMotion.standard,
            value: segments.map(\.id)
        )
    }

    @ViewBuilder
    private func segmentView(segment: TurnRailSegment<TurnStepSnapshot>, isLast: Bool) -> some View {
        switch segment {
        case .group(let rail):
            // One stable renderer for every group — collapse vs plain is an
            // INTERNAL style switch, never a view-type swap under the segment id
            // (that remounted the live rail on the thinking→tool transition).
            TurnCollapsedExploreGroup(
                groupId: rail.id,
                steps: rail.steps,
                group: rail.group,
                isLiveTrailingGroup: isLive && isLast,
                mode: mode,
                submitTopic: submitTopic,
                forcePlainRows: !rail.collapses,
                bodiesDeferred: bodiesDeferred,
                onNeedHeavyBodies: onNeedHeavyBodies
            )
        case .answer(_, let step):
            TurnPlainAnswerText(step: step)
        }
    }
}

/// Shared live pulse row (ellipsis + microcopy / tool verb) — always the trail element.
struct TurnLiveActivityStatusRow: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil

    var body: some View {
        TurnAlignedRow(icon: {
            TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
        }) {
            TurnLiveStatusBare(status: status, mode: mode, submitTopic: submitTopic)
        }
    }
}

/// A row's disclosure state: drawn as the chevron in the left gutter.
struct TurnDisclosure: Equatable {
    var expanded: Bool
    var hovered: Bool
}

/// Disclosure gutter, then the hard-left icon column — every rail row shares the same glyph and text start X.
struct TurnAlignedRow<Icon: View, Content: View>: View {
    /// Nil for a row that does not open: the gutter stays, empty.
    var disclosure: TurnDisclosure? = nil
    @ViewBuilder var icon: () -> Icon
    @ViewBuilder var content: () -> Content

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            Group {
                if let disclosure {
                    TurnRowChevron(expanded: disclosure.expanded, hovered: disclosure.hovered)
                } else {
                    Color.clear
                }
            }
            .frame(width: TurnActivityMetrics.gutterWidth, height: TurnActivityMetrics.rowMinHeight, alignment: .center)
            .frame(maxHeight: .infinity, alignment: .top)

            HStack(alignment: .top, spacing: TurnActivityMetrics.iconTextGap) {
                icon()
                    .frame(
                        width: TurnActivityMetrics.columnWidth,
                        height: TurnActivityMetrics.rowMinHeight,
                        alignment: .center
                    )
                    .frame(maxHeight: .infinity, alignment: .top)

                content()
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .frame(minHeight: TurnActivityMetrics.rowMinHeight, alignment: .leading)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Tool / thinking / answer glyph for the Cursor-style rail.
struct TurnStepGlyph: View {
    let step: TurnStepSnapshot

    private var isRunning: Bool {
        if step.kind == .thinking, step.completedAt != nil { return false }
        return step.isInFlight
    }
    private var isFailed: Bool { step.phase == .failed }

    var body: some View {
        Group {
            if isRunning, step.kind == .thinking {
                // Thought glyph — wipe-ellipsis belongs on the microcopy row below.
                Image(systemName: "brain")
                    .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                    .foregroundStyle(MokunTheme.railInk)
                    .accessibilityHidden(true)
            } else if isRunning {
                TurnActivityEllipsis(size: TurnActivityMetrics.iconSize)
            } else if isFailed {
                Image(systemName: "xmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                    .foregroundStyle(MokunTheme.danger)
                    .accessibilityLabel(String(localized: "Failed"))
            } else if step.phase == .cancelled {
                // Quiet on purpose: a stop is not an error, so no danger color.
                Image(systemName: "circle.slash")
                    .font(MokunType.glyph(TurnActivityMetrics.iconSize - 2, weight: .medium))
                    .foregroundStyle(MokunTheme.railInk)
                    .accessibilityLabel(String(localized: "Stopped"))
            } else if step.kind == .thinking {
                Image(systemName: "brain")
                    .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                    .foregroundStyle(MokunTheme.railInk)
                    .accessibilityHidden(true)
            } else if step.kind == .answer {
                Image(systemName: "text.alignleft")
                    .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                    .foregroundStyle(MokunTheme.railInk.opacity(MokunOpacity.dimmed))
                    .accessibilityHidden(true)
            } else {
                MokunSymbolImage(
                    name: presentationSymbolName(step.icon),
                    pointSize: TurnActivityMetrics.iconSize - 1,
                    weight: .medium
                )
                    .foregroundStyle(MokunTheme.railInk)
            }
        }
        .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
        // A step that settles swaps its glyph in place: the branches cross-fade, the slot never moves.
        .animation(MokunMotion.quick, value: glyphState)
    }

    private var glyphState: Int {
        if isRunning { return step.kind == .thinking ? 1 : 2 }
        if isFailed { return 3 }
        return step.phase == .cancelled ? 4 : 0
    }
}

/// The user's open/shut choice per explore group, and whether they opened its folded rows
/// ("+N more"). It outlives the view that made it (a lazy row, a re-created timeline). A choice
/// made while the group was the live trailing group lasts only while it is live: once the group
/// settles, `settle` drops it and the density default applies again. A choice made after that
/// persists for the rest of the turn.
@MainActor
enum TurnGroupExpansion {
    private struct Choice {
        var value: Bool
        var madeLive: Bool
    }

    private static var choices: [String: Choice] = [:]
    private static var order: [String] = []
    private static let capacity = 400

    /// `groupIsLive` is the group's state now: a live-made choice does not apply to a settled group.
    static func choice(for id: String, groupIsLive: Bool) -> Bool? {
        guard let choice = choices[id], groupIsLive || !choice.madeLive else { return nil }
        return choice.value
    }

    static func revealsAll(_ id: String, groupIsLive: Bool) -> Bool {
        choice(for: id + "#all", groupIsLive: groupIsLive) ?? false
    }

    static func revealAll(_ id: String, groupIsLive: Bool) {
        remember(true, for: id + "#all", groupIsLive: groupIsLive)
    }

    static func remember(_ expanded: Bool, for id: String, groupIsLive: Bool) {
        if choices.updateValue(Choice(value: expanded, madeLive: groupIsLive), forKey: id) == nil {
            order.append(id)
            if order.count > capacity { choices.removeValue(forKey: order.removeFirst()) }
        }
    }

    /// The group stopped being the live trailing group: forget what the user chose while it was.
    static func settle(_ id: String) {
        for key in [id, id + "#all"] where choices[key]?.madeLive == true {
            choices.removeValue(forKey: key)
            order.removeAll { $0 == key }
        }
    }
}

/// Cursor live thought: ticking label plus streaming body. Closes when the
/// next thought (or a tool) starts — completed thoughts stay in the header.
struct TurnLiveThinkingBlock: View {
    let steps: [TurnStepSnapshot]
    let reasoning: String?
    /// Survives the block closing and reopening between thoughts of one turn.
    @State private var view: TurnLiveThoughtView
    @State private var hovered = false
    /// The window is full: more text than its lines hold.
    @State private var overflows = false
    @Environment(\.chatFontSize) private var fontSize

    init(steps: [TurnStepSnapshot], reasoning: String?) {
        self.steps = steps
        self.reasoning = reasoning
        _view = State(initialValue: steps.first.map { TurnLiveThoughtFold.state($0.id) } ?? .windowed)
    }

    private var liveReasoningTail: String? { LiveThoughtViewport.window(of: reasoning) }

    private func set(_ next: TurnLiveThoughtView) {
        view = next
        if let first = steps.first { TurnLiveThoughtFold.remember(next, for: first.id) }
    }

    /// A click opens or shuts the thought; ⌥-click shows all of it, or goes back to the window.
    private func titleClicked() {
        if NSEvent.modifierFlags.contains(.option) {
            set(view == .full ? .windowed : .full)
        } else {
            set(view == .shut ? .windowed : .shut)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button(action: titleClicked) {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    TurnLoneLiveThinkingLine(steps: steps, now: context.date, shut: view == .shut, hovered: hovered)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .turnRowHover()
            .onHover { hovered = $0 }
            .accessibilityHint(view == .shut ? String(localized: "Expand steps") : String(localized: "Collapse steps"))
            if view != .shut, let reasoning = view == .full ? reasoning : liveReasoningTail {
                TurnAlignedRow {
                    Color.clear
                        .frame(width: TurnActivityMetrics.iconSize, height: 1)
                } content: {
                    VStack(alignment: .leading, spacing: 6) {
                        thought(reasoning)
                        if overflows || view == .full {
                            Button(view == .full ? String(localized: "Show less") : String(localized: "Show full thought")) {
                                set(view == .full ? .windowed : .full)
                            }
                            .buttonStyle(.plain)
                            .font(MokunType.chatChrome(fontSize, offset: -3, weight: .medium))
                            .foregroundStyle(MokunTheme.accent)
                        }
                    }
                }
            }
        }
    }

    /// The window clips and fades; the full thought is as tall as its text and the transcript follows its end.
    @ViewBuilder
    private func thought(_ text: String) -> some View {
        if view == .full {
            TurnThinkingExpandedDetailPublic(reasoning: text, isLive: true)
        } else {
            TurnThinkingExpandedDetailPublic(reasoning: text, isLive: true).liveThoughtViewport(overflowing: $overflows)
        }
    }
}

/// How a running turn shows its live reasoning: the clipped window, all of it, or only the title line.
enum TurnLiveThoughtView: Equatable {
    case windowed, full, shut
}

/// Which view each running turn's live reasoning has; a turn is named by its first step. Only the
/// choices that differ from the window are kept.
@MainActor
enum TurnLiveThoughtFold {
    private static var chosen: [(id: String, view: TurnLiveThoughtView)] = []
    private static let capacity = 64

    static func state(_ id: String) -> TurnLiveThoughtView {
        chosen.first { $0.id == id }?.view ?? .windowed
    }

    static func remember(_ view: TurnLiveThoughtView, for id: String) {
        chosen.removeAll { $0.id == id }
        guard view != .windowed else { return }
        chosen.append((id, view))
        if chosen.count > capacity { chosen.removeFirst() }
    }
}

/// Lone in-flight thinking — plain row with a ticking present-tense label.
private struct TurnLoneLiveThinkingLine: View {
    let steps: [TurnStepSnapshot]
    let now: Date
    let shut: Bool
    let hovered: Bool
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var label: String {
        TurnThinkingDuration.label(for: steps, now: now) ?? String(localized: "Thinking…")
    }

    var body: some View {
        TurnAlignedRow(disclosure: TurnDisclosure(expanded: !shut, hovered: hovered)) {
            Image(systemName: "brain")
                .font(MokunType.glyph(TurnActivityMetrics.iconSize - 1, weight: .medium))
                .foregroundStyle(MokunTheme.railInk)
                .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
                .accessibilityHidden(true)
        } content: {
            ActivityShimmeringText(
                text: label,
                font: MokunType.chatUi(fontSize).monospacedDigit(),
                active: !reduceMotion
            )
            .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Mid-turn narration — same serif prose as the final answer bubble.
private struct TurnPlainAnswerText: View {
    let step: TurnStepSnapshot
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.proseFace) private var proseFace

    private var text: String {
        let summary = step.summary.trimmingCharacters(in: .whitespacesAndNewlines)
        if !summary.isEmpty { return summary }
        return step.reasoning?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    var body: some View {
        if text.isEmpty {
            EmptyView()
        } else {
            // No rail glyph and no icon-column inset — mid-turn prose starts
            // at the same X as the final answer, not under the tool labels.
            MarkdownText(text)
                .font(MokunTheme.bodyFont(fontSize, face: proseFace))
                .foregroundStyle(MokunTheme.ink)
                .environment(\.markdownProseForeground, MokunTheme.ink)
                .markdownPreferUiFont(false)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, 2)
                .transition(.opacity)
        }
    }
}
