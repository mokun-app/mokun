import SwiftUI
import MokunGUIKit

/// The turn's activity on its sheet: each rail group as a section of beats, with the model's words
/// between them.
struct TurnSegmentedTimeline: View {
    let steps: [TurnStepSnapshot]
    /// The runtime's step groups for `steps`.
    var groups: [TurnGroup] = []
    var liveStatus: ChatGenerationStatusKind? = nil
    var mode: MokunSurfaceMode = .chat
    var isLive: Bool = false
    var proseSize: CGFloat = 16
    @EnvironmentObject private var api: CompanionAPI

    private var segments: [TurnRailSegment<TurnStepSnapshot>] {
        TurnRailLayout.segments(steps: steps, groups: groups, id: \.id, isAnswer: { $0.kind == .answer })
    }
    private var showsLiveStatus: Bool { isLive && liveStatus != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s20) {
            ForEach(Array(segments.enumerated()), id: \.element.id) { index, segment in
                switch segment {
                case .group(let rail):
                    TurnSheetSection(
                        steps: rail.steps, group: rail.group,
                        facts: TurnRailGroupFacts(
                            steps: rail.steps, group: rail.group, isLive: isLive && index == segments.count - 1),
                        collapses: rail.collapses, mode: mode)
                case .answer(_, let step):
                    TurnPlainAnswerText(step: step, proseSize: proseSize)
                }
            }
            if showsLiveStatus, let liveStatus, !steps.contains(where: { $0.phase == .running || $0.phase == .pending }) {
                HStack(spacing: CompanionSpace.s12) {
                    TurnRunningDot().frame(width: TurnSheetMetrics.glyphColumn)
                    TurnLiveStatusBare(status: liveStatus, mode: mode)
                }
                .frame(minHeight: OpaqueChromeMetrics.side)
            }
        }
        .padding(.horizontal, CompanionSpace.s16)
        .environment(\.toolMessageIndex, ToolMessageIndex(api.state.messages ?? []))
        .environment(\.railSectionShowsTime, groupCount > 1)
    }

    private var groupCount: Int {
        segments.count { if case .group = $0 { true } else { false } }
    }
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

struct TurnLiveStatusBare: View {
    let status: ChatGenerationStatusKind
    var mode: MokunSurfaceMode = .chat
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var phrase: String {
        switch status {
        case .compacting: return String(localized: "Compacting context…")
        case .waitingProvider: return String(localized: "Waiting for provider…")
        case .loadingModel: return String(localized: "Loading the model…")
        case .waitingForModel: return String(localized: "Waiting for another chat to finish…")
        case .awaitingPermission: return String(localized: "Waiting for your approval…")
        case .awaitingInput: return String(localized: "Waiting for your input…")
        case .whimsicalIdle, .composing: return String(localized: "Working")
        }
    }

    var body: some View {
        ActivityShimmeringText(text: phrase, font: MokunType.railTitle, active: !reduceMotion)
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
