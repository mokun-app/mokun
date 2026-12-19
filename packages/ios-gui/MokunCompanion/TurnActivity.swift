import MokunGUIKit
import SwiftUI

/// A turn's work in one line on the phone: how long it ran, how many rows its steps make on the activity
/// sheet and how many of those stayed failed. The transcript shows this line; the steps open in the sheet.
struct TurnActivitySummary: Equatable {
    let elapsedMs: Int?
    /// Tool, agent and run rows the sheet shows: repeats merged, a retried failure riding on its retry.
    let toolRows: Int
    /// Rows that stayed failed (the runtime's `recoveredStepIds` ride on the row that retried them).
    let failedRows: Int
    let thoughtMs: Int
    /// The step of the last row that stayed failed; its reason reads under a finished turn's line.
    let lastFailure: TurnStepSnapshot?

    /// Nil for a turn with neither tools nor thoughts: it has no activity to open.
    static func of(_ steps: [TurnStepSnapshot], groups: [TurnGroup], now: Date = Date()) -> TurnActivitySummary? {
        let thoughts = steps.filter { $0.kind == .thinking }
        guard steps.contains(where: { $0.kind == .tool }) || !thoughts.isEmpty else { return nil }
        let rows = turnActivityRows(steps, groups: groups)
        let failed = rows.filter { $0.chip.phase == .failed }
        return TurnActivitySummary(
            elapsedMs: turnElapsedMs(steps, now: now),
            toolRows: rows.count,
            failedRows: failed.count,
            thoughtMs: ThinkingDurationFormat.totalMs(thoughts.map(\.asCollapseStep), now: now),
            lastFailure: failed.last?.steps.last
        )
    }

    /// "12 steps"; nil for a turn of thoughts only.
    var stepsText: String? {
        toolRows > 0 ? String(localized: "\(toolRows) steps", comment: "Turn activity: number of tool steps a turn took") : nil
    }

    /// "Worked 1m 12s · 12 steps"; a turn of thoughts only reads as its thought, "Thought for 4s".
    var headline: String {
        guard let stepsText else {
            return thoughtMs >= ThinkingDurationFormat.minDisplayedMs
                ? formatThoughtDuration(thoughtMs) : String(localized: "Thought briefly")
        }
        guard let elapsedMs, elapsedMs >= 1000 else { return stepsText }
        return String(
            localized: "Worked \(formatTurnElapsed(elapsedMs)) · \(stepsText)",
            comment: "Turn activity line: how long a turn worked, then its step count")
    }

    /// "1 failed"; nil when nothing stayed failed.
    var failedText: String? {
        failedRows > 0
            ? String(localized: "\(failedRows) failed", comment: "Turn activity: tool steps that failed and were not retried")
            : nil
    }

    var accessibilityText: String { [headline, failedText].compactMap { $0 }.joined(separator: ", ") }
}

/// A call of a settled turn as the activity sheet draws it: a chip of the beats, with its steps.
struct TurnActivityRow {
    let chip: RailChip
    let steps: [TurnStepSnapshot]
}

/// The calls of a settled turn, in order: repeats merged, a retried failure riding on its retry.
func turnActivityRows(_ steps: [TurnStepSnapshot], groups: [TurnGroup]) -> [TurnActivityRow] {
    TurnRailLayout.segments(steps: steps, groups: groups, id: \.id, isAnswer: { $0.kind == .answer })
        .flatMap { segment -> [TurnActivityRow] in
            guard case .group(let rail) = segment else { return [] }
            let shown = droppingFoldedBrowserSteps(rail.steps)
            let byId = Dictionary(shown.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
            return RailBeats.project(
                steps: shown.map(\.asRailStep), live: false,
                recoveredStepIds: rail.group?.recoveredStepIds ?? [], runs: rail.group?.runs ?? []
            ).beats.flatMap(\.chips).map { chip in
                TurnActivityRow(chip: chip, steps: chip.stepIds.compactMap { byId[$0] })
            }
        }
}

/// The finished turn's one line above its answer, with the reason of a failure that stayed under it; a
/// tap opens the turn's activity.
struct TurnActivityLine: View {
    let summary: TurnActivitySummary
    let open: () -> Void
    @Environment(\.toolMessageIndex) private var toolMessages

    private var symbol: String {
        if summary.failedRows > 0 { return "exclamationmark.circle" }
        return summary.toolRows > 0 ? "checkmark.circle" : "brain"
    }

    /// "npm run e2e: Port 5173 is in use" — the target, then the runtime's reason.
    private var failureLine: String? {
        guard let step = summary.lastFailure else { return nil }
        let message = toolMessages.message(for: step)
        let reason = message?.presentation?.detail?.failureHeadline
            ?? turnToolFailureFallback(raw: message?.text, step: step)
        let target = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return target.isEmpty || reason.hasPrefix(target) ? reason : "\(target): \(reason)"
    }

    var body: some View {
        Button {
            Haptics.tap()
            open()
        } label: {
            VStack(alignment: .leading, spacing: CompanionSpace.s0) {
                TurnActivityLineFrame {
                    Image(systemName: symbol)
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(summary.failedRows > 0 ? MokunTheme.danger : MokunTheme.inkMuted)
                } content: {
                    lineText
                        .companionFont(MokunType.railTitle)
                        .monospacedDigit()
                        .lineLimit(1)
                } trailing: {
                    EmptyView()
                }
                if let failureLine {
                    Text(failureLine)
                        .companionFont(MokunType.railDetail)
                        .foregroundStyle(MokunTheme.danger)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                        .padding(.leading, TurnActivityLineMetrics.textInset)
                        .padding(.bottom, CompanionSpace.s6)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel([summary.accessibilityText, failureLine].compactMap { $0 }.joined(separator: ", "))
        .accessibilityHint(Text("Shows the steps"))
    }

    private var lineText: Text {
        let head = Text(summary.headline).foregroundStyle(MokunTheme.inkSecondary)
        guard let failed = summary.failedText else { return head }
        return Text("\(head)\(Text(" · ").foregroundStyle(MokunTheme.inkSecondary))\(Text(failed).foregroundStyle(MokunTheme.danger))")
    }
}

enum TurnActivityLineMetrics {
    /// Where an activity line's words start: the glyph column and the gap after it. @provenance derived
    static let textInset = TurnActivityMetrics.columnWidth + CompanionSpace.s8
}

/// The shape both activity lines share, live and finished: the glyph column, the words, the trailing
/// facts and the chevron, one tap-target tall. The live line turns into the finished one in place.
struct TurnActivityLineFrame<Glyph: View, Content: View, Trailing: View>: View {
    @ViewBuilder var glyph: () -> Glyph
    @ViewBuilder var content: () -> Content
    @ViewBuilder var trailing: () -> Trailing

    var body: some View {
        HStack(spacing: CompanionSpace.s8) {
            glyph().frame(width: TurnActivityMetrics.columnWidth)
            content()
            trailing()
            Image(systemName: "chevron.right")
                .companionFont(MokunType.railChevron)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Spacer(minLength: 0)
        }
        .frame(minHeight: OpaqueChromeMetrics.side)
    }
}

/// The running turn's one line in the transcript, where its finished line will stand: what runs now
/// (or the plan item it works on) and for how long. A tap opens the activity; the approval card and the
/// stop button stay where they are, so a wait for approval names no command here.
struct TurnLiveActivityLine: View {
    let steps: [TurnStepSnapshot]
    let liveStatus: ChatGenerationStatusKind?
    /// The session's plan while the turn works through it; its item in progress is what the line names.
    var plan: TurnLivePlanItem? = nil
    var mode: MokunSurfaceMode = .chat
    let open: () -> Void
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    private let metrics = RailMetrics()
    private var dotDiameter: CGFloat { metrics(TurnActivityMetrics.iconSize) * TurnRunningDot.diameterRatio }

    /// The tool in flight, if any.
    private var runningTool: TurnStepSnapshot? {
        steps.last { $0.kind == .tool && ($0.phase == .running || $0.phase == .pending) }
    }

    /// The thought in flight: the line says how long it has run, never what it says.
    private var runningThought: TurnStepSnapshot? {
        steps.last { $0.kind == .thinking && ($0.phase == .running || $0.phase == .pending) }
    }

    /// A wait for the person outranks what runs: the card below says what to decide.
    private var waitStatus: ChatGenerationStatusKind? {
        switch liveStatus {
        case .awaitingPermission, .awaitingInput: liveStatus
        default: nil
        }
    }

    var body: some View {
        Button {
            Haptics.tap()
            open()
        } label: {
            TimelineView(.periodic(from: .now, by: 1)) { context in
                TurnActivityLineFrame {
                    CompanionWorkingDot(
                        tint: CompanionTheme.accent, diameter: dotDiameter, label: String(localized: "In progress")
                    )
                } content: {
                    words
                } trailing: {
                    if let ms = turnElapsedMs(steps, now: context.date), ms >= 1000 {
                        Text(formatTurnElapsed(ms))
                            .companionFont(MokunType.railDetail)
                            .monospacedDigit()
                            .contentTransition(.numericText())
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .fixedSize()
                    }
                }
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text("Shows the steps"))
    }

    @ViewBuilder
    private var words: some View {
        Group { wordsBody }.frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder
    private var wordsBody: some View {
        if let waitStatus {
            TurnLiveStatusBare(status: waitStatus, mode: mode)
        } else if let plan {
            HStack(spacing: CompanionSpace.s8) {
                Text(plan.position)
                    .companionFont(CompanionTheme.chrome(MokunType.railDetailSize, weight: .semibold).followingChatText())
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .padding(.horizontal, CompanionSpace.s6)
                    .padding(.vertical, CompanionSpace.s2)
                    .background(RoundedRectangle(cornerRadius: CompanionRadius.segment, style: .continuous)
                        .fill(CompanionTheme.panelMuted))
                    .fixedSize()
                ActivityShimmeringText(text: plan.content, font: MokunType.railTitle, active: !reduceMotion)
                    .lineLimit(1)
            }
        } else if let runningTool {
            HStack(spacing: CompanionSpace.s6) {
                ActivityShimmeringText(text: runningTool.displayTitle, font: MokunType.railTitle, active: !reduceMotion)
                    .lineLimit(1)
                    .fixedSize()
                if let target = runningTool.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines), !target.isEmpty,
                   !looksLikeTechnicalDump(target) {
                    Text(target)
                        .companionFont(MokunType.railMono)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
            }
        } else if let runningThought {
            TurnThinkingClock(step: runningThought)
        } else if let liveStatus, !liveStatus.isIdlePlaceholder {
            TurnLiveStatusBare(status: liveStatus, mode: mode)
        } else {
            Text("Working")
                .companionFont(MokunType.railTitle)
                .foregroundStyle(CompanionTheme.ink)
        }
    }
}

/// The plan item a live turn works on: "4/7" and its words.
struct TurnLivePlanItem: Equatable {
    let position: String
    let content: String

    /// Nil when no item is in progress (no plan, or a plan the run has settled).
    init?(todos: [CompanionTodo]?, generating: Bool) {
        guard let todos, !todos.isEmpty else { return nil }
        let progress = TodoProgressPresentation(statuses: todos.map(\.status), isGenerating: generating)
        guard let index = progress.activeIndex else { return nil }
        let content = todos[index].content.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !content.isEmpty else { return nil }
        position = "\((index + 1).formatted())/\(todos.count.formatted())"
        self.content = content
    }
}

/// A turn's steps on their own sheet: the runtime's groups as sections, each step a row that opens its
/// page, the model's words between them. What waits for the person stands first; the plan items still
/// to come close a live sheet. A live sheet opens at its end and follows the run.
struct TurnActivitySheet: View {
    let steps: [TurnStepSnapshot]
    let groups: [TurnGroup]
    let isLive: Bool
    let liveStatus: ChatGenerationStatusKind?
    let proseSize: CGFloat
    /// Plan items the live run has not started.
    var pendingPlan: [CompanionTodo] = []
    @Environment(\.dismiss) private var dismiss

    private var waitStatus: ChatGenerationStatusKind? {
        switch liveStatus {
        case .awaitingPermission, .awaitingInput: liveStatus
        default: nil
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: CompanionSpace.s16) {
                    if let waitStatus { waitBanner(waitStatus) }
                    TurnSegmentedTimeline(
                        steps: steps, groups: groups, liveStatus: waitStatus == nil ? liveStatus : nil, mode: .chat,
                        isLive: isLive, proseSize: proseSize
                    )
                    if isLive, !pendingPlan.isEmpty { pendingPlanList }
                }
                .padding(.vertical, CompanionSpace.s12)
            }
            // A live sheet opens at the run's end and stays there as rows arrive; a short one still
            // starts at the top rather than hanging at the bottom of the sheet.
            .defaultScrollAnchor(.top, for: .alignment)
            .defaultScrollAnchor(isLive ? .bottom : .top, for: .initialOffset)
            .defaultScrollAnchor(isLive ? .bottom : .top, for: .sizeChanges)
            .environment(\.railPlacement, .sheet)
            .companionBackground()
            .navigationTitle(Text("Activity"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    /// The one tinted line of the sheet: the run waits for the person, whose card is in the chat.
    private func waitBanner(_ status: ChatGenerationStatusKind) -> some View {
        Button {
            Haptics.tap()
            dismiss()
        } label: {
            HStack(spacing: CompanionSpace.s12) {
                Image(systemName: status == .awaitingInput ? "questionmark.circle" : "hand.raised")
                    .companionFont(MokunType.railGlyph)
                    .foregroundStyle(CompanionTheme.accent)
                    .frame(width: TurnSheetMetrics.glyphColumn)
                TurnLiveStatusBare(status: status)
                Image(systemName: "chevron.right")
                    .companionFont(MokunType.railChevron)
                    .foregroundStyle(CompanionTheme.accent)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, CompanionSpace.s12)
            .frame(minHeight: OpaqueChromeMetrics.side)
            .background(RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous)
                .fill(CompanionTheme.accent.opacity(CompanionOpacity.tint)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint(Text("Back to the chat"))
        .padding(.horizontal, CompanionSpace.s16)
    }

    private var pendingPlanList: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            Text("Still to do", comment: "Activity sheet: heading over the plan items a running turn has not started")
                .companionFont(MokunType.railSection)
                .foregroundStyle(MokunTheme.inkSecondary)
                .padding(.bottom, CompanionSpace.s4)
                .accessibilityAddTraits(.isHeader)
            ForEach(pendingPlan) { todo in
                HStack(spacing: CompanionSpace.s12) {
                    Image(systemName: "circle")
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: TurnSheetMetrics.glyphColumn)
                    Text(todo.content)
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(2)
                }
                .frame(minHeight: CompanionSpace.s40)
            }
        }
        .padding(.horizontal, CompanionSpace.s16)
    }
}

/// Where a rail is drawn: inline in the transcript, or on the activity sheet, where groups are sections
/// of a plain list and a row opens the step's own page.
enum RailPlacement {
    case transcript
    case sheet
}

extension EnvironmentValues {
    @Entry var railPlacement: RailPlacement = .transcript
    /// On the sheet, whether a section prints its time: not when it is the turn's only section, whose
    /// time the sheet's title already says.
    @Entry var railSectionShowsTime = true
}
