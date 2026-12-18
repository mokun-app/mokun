import SwiftUI
import MokunGUIKit

/// Cursor-style turn rail — collapsed tool batches + plain answers, hard-left
/// aligned icons. Ported from packages/swift-gui …/TurnSegmentedTimeline.swift,
/// adapted to the companion's CompanionAPI/ChatMessage/MarkdownView.
struct TurnSegmentedTimeline: View {
    let steps: [TurnStepSnapshot]
    /// The runtime's step groups for `steps`.
    var groups: [TurnGroup] = []
    var liveStatus: ChatGenerationStatusKind? = nil
    var mode: MokunSurfaceMode = .chat
    var isLive: Bool = false
    var proseSize: CGFloat = 16
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.railPlacement) private var placement

    private var segments: [TurnRailSegment<TurnStepSnapshot>] {
        TurnRailLayout.segments(steps: steps, groups: groups, id: \.id, isAnswer: { $0.kind == .answer })
    }
    private var showsLiveStatus: Bool { isLive && liveStatus != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: placement == .sheet ? CompanionSpace.s20 : TurnActivityMetrics.groupSpacing) {
            ForEach(Array(segments.enumerated()), id: \.element.id) { index, segment in
                switch segment {
                case .group(let rail):
                    TurnCollapsedExploreGroup(
                        steps: rail.steps,
                        group: rail.group,
                        collapses: rail.collapses,
                        isLiveTrailingGroup: isLive && index == segments.count - 1,
                        mode: mode
                    )
                case .answer(_, let step):
                    TurnPlainAnswerText(step: step, proseSize: proseSize)
                }
            }

            if showsLiveStatus, let liveStatus {
                // A running tool is a pulse row of its group; a thought in flight has no row of its
                // own, so this line stays the one live phrase instead of a second copy in the group.
                let trailingHasRunningTool = segments.last.map { segment -> Bool in
                    if case .group(let rail) = segment {
                        return liveRunningSteps(in: rail.steps).contains { $0.kind == .tool }
                    }
                    return false
                } ?? false
                if !trailingHasRunningTool {
                    if placement == .sheet {
                        HStack(spacing: CompanionSpace.s12) {
                            TurnRunningDot().frame(width: TurnSheetMetrics.glyphColumn)
                            TurnLiveStatusBare(status: liveStatus, mode: mode)
                        }
                        .frame(minHeight: OpaqueChromeMetrics.side)
                    } else {
                        TurnAlignedRow(icon: {
                            TurnRunningDot()
                        }) {
                            TurnLiveStatusBare(status: liveStatus, mode: mode)
                        }
                    }
                }
            }
        }
        .padding(.leading, placement == .sheet ? CompanionSpace.s16 : ChatGutter.rowHorizontal)
        .padding(.trailing, placement == .sheet ? CompanionSpace.s16 : CompanionSpace.s10)
        // A new segment appears without an animation of its own; the group animates what happens
        // inside it (its rows, its height) under its own modifiers.
        .animation(nil, value: SegmentsKey(count: segments.count, last: steps.last?.id))
        .environment(\.toolMessageIndex, ToolMessageIndex(api.state.messages ?? []))
        .environment(\.railSectionShowsTime, groupCount > 1)
        .environment(\.railSheetOutline, placement == .sheet && TurnSheetOutline.folds(steps, groups: groups))
    }

    private var groupCount: Int {
        segments.count { if case .group = $0 { true } else { false } }
    }
}

private struct SegmentsKey: Equatable {
    let count: Int
    let last: String?
}

/// A finished row's mark: a small success check.
struct TurnDoneCheck: View {
    var body: some View {
        Image(systemName: "checkmark")
            .companionFont(MokunType.railGlyph)
            .foregroundStyle(CompanionTheme.success)
            .accessibilityLabel(String(localized: "Done"))
    }
}

struct TurnStepGlyph: View {
    let step: TurnStepSnapshot

    private var isRunning: Bool { step.phase == .running || step.phase == .pending }
    private var isFailed: Bool { step.phase == .failed }
    /// The status glyph a settling step cross-fades between (the row itself stays).
    private var glyphState: String { "\(step.phase)-\(step.kind)" }

    var body: some View {
        ZStack {
            glyph.id(glyphState).transition(.opacity)
        }
        .animation(CompanionMotion.quick, value: glyphState)
        .railGlyphFrame()
    }

    @ViewBuilder
    private var glyph: some View {
        Group {
            if isRunning {
                TurnRunningDot()
            } else if isFailed {
                Image(systemName: "xmark")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.danger)
                    .accessibilityLabel(String(localized: "Failed"))
            } else if step.phase == .cancelled {
                // Quiet on purpose: a stop is not an error, so no danger color.
                Image(systemName: "circle.slash")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityLabel(String(localized: "Stopped"))
            } else if step.kind == .thinking {
                Image(systemName: "brain")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted)
            } else if step.kind == .answer {
                Image(systemName: "text.alignleft")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(MokunTheme.inkMuted.opacity(CompanionOpacity.dimmed))
            } else {
                TurnDoneCheck()
            }
        }
    }
}

/// Mid-turn narration — reading-size prose, no rail glyph, no icon-column inset.
struct TurnPlainAnswerText: View {
    let step: TurnStepSnapshot
    var proseSize: CGFloat = 16

    private var text: String {
        let summary = step.summary.trimmingCharacters(in: .whitespacesAndNewlines)
        if !summary.isEmpty { return summary }
        return step.reasoning?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    @Environment(\.railPlacement) private var placement
    @Environment(\.chatTextScale) private var chatTextScale

    var body: some View {
        if text.isEmpty {
            EmptyView()
        } else if placement == .sheet {
            // On the sheet the model's words between steps are context, not the answer: the rail's face.
            MarkdownView(text: text, proseSize: MokunType.railTitleSize * chatTextScale, thought: true)
                .foregroundStyle(MokunTheme.inkSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, CompanionSpace.s2)
        } else {
            MarkdownView(text: text, proseSize: proseSize)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.vertical, CompanionSpace.s2)
                .transition(.opacity)
        }
    }
}

/// Marks a row that thoughts led up to; they open with the row.
struct TurnThoughtGlyph: View {
    var body: some View {
        Image(systemName: "brain")
            .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .medium))
            .foregroundStyle(MokunTheme.inkMuted.opacity(CompanionOpacity.dimmed))
            .layoutPriority(1)
            .accessibilityLabel(String(localized: "Thought"))
    }
}

struct TurnCursorLiveActionLine: View {
    let step: TurnStepSnapshot
    /// Reasoning of the thoughts that led up to this tool; only their glyph shows while it runs.
    var thoughts: [String] = []
    var mode: MokunSurfaceMode = .chat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.railPlacement) private var placement

    private var verb: String {
        if step.kind == .thinking {
            return generationIdlePhrase(at: Date(), mode: mode)
        }
        return step.displayTitle
    }

    /// The step in flight on the activity sheet: a sheet row whose glyph is the dot and whose trailing
    /// fact is its clock.
    private var sheetLine: some View {
        HStack(alignment: .center, spacing: CompanionSpace.s12) {
            TurnSheetGlyph(step: step)
            ActivityShimmeringText(text: verb, font: MokunType.railTitle, active: !reduceMotion)
                .lineLimit(1)
                .layoutPriority(1)
            if let detail = facts.detail {
                // What the tool reports doing ("Read 2 of 4 pages") is prose; only a bare target is a path.
                let mono = !reportsActivity && TurnRailRowFacts.detailIsMonospace(detail, step: step, members: [])
                Text(detail)
                    .companionFont(mono ? MokunType.railMono : MokunType.railDetail)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(mono ? .middle : .tail)
            }
            Spacer(minLength: 0)
            if let started = step.startedAt {
                TimelineView(.periodic(from: .now, by: 1)) { context in
                    Text(elapsedLabel(seconds: max(0, Int(context.date.timeIntervalSince1970 - started / 1000))))
                        .companionFont(MokunType.railDetail)
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .foregroundStyle(MokunTheme.railInk)
                        .fixedSize()
                }
            }
        }
        .padding(.vertical, TurnSheetMetrics.rowVertical)
        .frame(minHeight: OpaqueChromeMetrics.side)
    }

    private var reportsActivity: Bool {
        !(step.activity?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "").isEmpty
    }

    private var facts: RailRowFacts {
        var raw: String?
        if let activity = step.activity?.trimmingCharacters(in: .whitespacesAndNewlines), !activity.isEmpty {
            raw = activity
        } else if let subtitle = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !subtitle.isEmpty, !looksLikeTechnicalDump(subtitle) {
            raw = subtitle
        }
        return TurnRailRowFacts.resolve(step: step, members: [], title: verb, detail: raw, running: true)
    }

    var body: some View {
        if placement == .sheet { sheetLine } else { transcriptLine }
    }

    private var transcriptLine: some View {
        TurnAlignedRow {
            TurnStepGlyph(step: step)
        } content: {
            HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
                if step.kind == .thinking {
                    TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                        ActivityShimmeringText(
                            text: generationIdlePhrase(at: context.date, mode: mode),
                            font: MokunType.railTitle,
                            active: !reduceMotion
                        )
                    }
                } else {
                    ActivityShimmeringText(
                        text: verb,
                        font: MokunType.railTitle,
                        active: !reduceMotion
                    )
                }

                if let detail = facts.detail {
                    Text(detail)
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.railInk)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                if !thoughts.isEmpty { TurnThoughtGlyph() }

                Spacer(minLength: 0)

                TurnRowCluster(steps: [step.asRailStep]) {
                    if !facts.programs.isEmpty { TurnProgramTags(facts: facts) }
                }
            }
        }
    }
}


struct TurnLiveStatusBare: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .chat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var phrase: String {
        switch status {
        case .compacting: return String(localized: "Compacting context…")
        case .waitingProvider: return String(localized: "Waiting for provider…")
        case .awaitingPermission: return String(localized: "Waiting for your approval…")
        case .awaitingInput: return String(localized: "Waiting for your input…")
        case .whimsicalIdle, .composing:
            return generationIdlePhrase(at: Date(), mode: mode)
        }
    }

    private var usesIdlePhrase: Bool {
        switch status {
        case .whimsicalIdle, .composing: return true
        default: return false
        }
    }

    var body: some View {
        Group {
            if usesIdlePhrase {
                TimelineView(.periodic(from: .now, by: generationIdlePhraseCycleDuration)) { context in
                    ActivityShimmeringText(
                        text: generationIdlePhrase(at: context.date, mode: mode),
                        font: MokunType.railTitle,
                        active: !reduceMotion
                    )
                }
            } else {
                ActivityShimmeringText(
                    text: phrase,
                    font: MokunType.railTitle,
                    active: !reduceMotion
                )
            }
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
