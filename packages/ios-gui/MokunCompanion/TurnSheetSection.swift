import MokunGUIKit
import SwiftUI

/// What a rail group's header says, read the same way inline and on the activity sheet: the runtime's
/// header text (`contracts/rail-header.json`) with the clock of a thought in flight, the time that
/// trails it and the glyph a settled group wears.
struct TurnRailGroupFacts {
    let steps: [TurnStepSnapshot]
    let group: TurnGroup?
    let isLive: Bool

    var historySteps: [TurnStepSnapshot] { collapsedHistorySteps(in: steps) }

    /// The phone has no live reasoning window under the header, so the clock follows the title open or shut.
    func header(now: Date, expanded: Bool, hasFoldedRows: Bool) -> RailHeader {
        let label = thoughtClock(now: now)
        return group?.header(runningThoughtLabel: label, expanded: expanded, hasFoldedRows: hasFoldedRows)
            ?? RailHeader(
                title: [], clock: label, trailing: nil, chipsLine: [],
                showsDiff: RailHeader.showsDiff(expanded: expanded, hasFoldedRows: hasFoldedRows)
            )
    }

    /// "Thinking for 12s" while a thought of the live group is in flight; nil under half a second.
    func thoughtClock(now: Date) -> String? {
        guard isLive,
              steps.contains(where: { $0.kind == .thinking && $0.phase != .completed && $0.phase != .failed
                  && $0.phase != .cancelled && $0.completedAt == nil })
        else { return nil }
        let ms = ThinkingDurationFormat.totalMs(steps.map(\.asCollapseStep), now: now)
        return ms >= ThinkingDurationFormat.minDisplayedMs ? ThinkingDurationFormat.formatThinking(ms) : nil
    }

    /// What trails: the time chip, else (live, or a group whose title names no duration) the turn's
    /// elapsed time. Nothing while the thought clock follows the title or the time became the title.
    func trailingText(_ shipped: RailHeader, now: Date) -> String? {
        if let trailing = shipped.trailing { return trailing }
        guard shipped.clock == nil, !shipped.title.isEmpty, isLive || !railSummaryCarriesDuration(steps),
              let ms = turnElapsedMs(steps, now: now), ms >= 1000 else { return nil }
        return formatTurnElapsed(ms)
    }

    /// A group that ran under a plan item wears a check once settled (the live group draws the dot).
    var summaryIconName: String {
        if group?.todo != nil { return "checkmark.circle" }
        let history = historySteps
        if history.contains(where: { $0.icon == .write }) { return "pencil.line" }
        if history.contains(where: { $0.icon == .read || $0.icon == .image }) { return "doc.text.magnifyingglass" }
        if history.contains(where: { $0.icon == .web || $0.icon == .search }) { return "globe" }
        if history.contains(where: { $0.icon == .mcp || ($0.toolName?.hasPrefix("mcp_") ?? false) }) {
            return "puzzlepiece.extension"
        }
        if history.contains(where: { $0.kind == .thinking }) { return "brain" }
        return "list.bullet.rectangle"
    }
}

/// A rail group on the activity sheet: its headline and time over the group's beats.
struct TurnSheetSection: View {
    let steps: [TurnStepSnapshot]
    var group: TurnGroup? = nil
    let facts: TurnRailGroupFacts
    let collapses: Bool
    var mode: MokunSurfaceMode = .chat
    @Environment(\.railSectionShowsTime) private var showsTime

    private var titled: Bool { collapses && (facts.isLive || !facts.historySteps.isEmpty) }

    private var projection: RailBeatProjection {
        let shown = droppingFoldedBrowserSteps(steps)
        return RailBeats.project(
            steps: shown.map(\.asRailStep), live: facts.isLive,
            recoveredStepIds: group?.recoveredStepIds ?? [], runs: group?.runs ?? [])
    }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            if titled {
                TimelineView(.periodic(from: .now, by: facts.isLive ? 1 : 3600)) { context in
                    subhead(now: context.date)
                }
            }
            TurnBeatList(projection: projection, steps: steps, group: group, mode: mode)
        }
    }

    /// A live section names no failure count: its retry may still run, and the failed row says it.
    private func titleParts(_ shipped: RailHeader) -> [TurnGroup.HeaderPart] {
        let parts = facts.isLive ? shipped.title.filter { !$0.isFailed } : shipped.title
        return parts.isEmpty && facts.isLive ? [TurnGroup.HeaderPart(text: String(localized: "Working"))] : parts
    }

    /// The section's title: its headline and time over the beats.
    private func subhead(now: Date) -> some View {
        let shipped = facts.header(now: now, expanded: true, hasFoldedRows: false)
        let trailing = (showsTime ? sectionTime(now: now) : nil) ?? ""
        return HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
            ExploreCollapseSummaryText(parts: titleParts(shipped), style: .section)
            Spacer(minLength: 0)
            if !trailing.isEmpty {
                Text(trailing)
                    .companionFont(MokunType.railDetail)
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
                    .fixedSize()
            }
        }
        .padding(.top, CompanionSpace.s4)
        .padding(.bottom, CompanionSpace.s2)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    /// The section's own time, "18m 40s": the header's time chip reads "Worked …", which beside a
    /// section title says the verb once too often.
    private func sectionTime(now: Date) -> String? {
        guard let ms = turnElapsedMs(facts.steps, now: now), ms >= 1000 else { return nil }
        return formatTurnElapsed(ms)
    }
}
