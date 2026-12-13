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

/// One display row of a rail, whatever its kind: an agent's run, an edit → check run, a browser card or a
/// tool / thought row.
struct TurnRailLine: View {
    let item: RailDisplayRow<TurnStepSnapshot>
    var mode: MokunSurfaceMode = .chat

    var body: some View {
        if item.row.kind == .agent {
            TurnAgentRailRow(item: item)
        } else if item.row.kind == .run, item.run != nil {
            TurnRunRailRow(item: item)
        } else if item.members.contains(where: { $0.browser?.card != nil }) {
            BrowserStepCardRows(steps: item.members)
        } else {
            TurnCursorStepLine(
                step: item.step, mode: mode, mergedDetail: item.mergedDetail,
                thoughts: item.thoughts, members: item.members, retried: item.retried
            )
        }
    }

    /// Agent, run and browser rows lay out their own line; on the sheet they get the row's padding.
    var drawsOwnSheetPadding: Bool {
        !(item.row.kind == .agent || (item.row.kind == .run && item.run != nil)
            || item.members.contains(where: { $0.browser?.card != nil }))
    }
}

enum TurnSheetOutline {
    /// Above this many rows a turn's sheet folds its settled sections; up to it every row is open, as
    /// one screen holds them. @provenance design
    static let rowThreshold = 8
    /// Consecutive read and search rows that fold into one line in an open section of a long turn.
    /// @provenance design
    static let lookupRun = 3

    /// Whether a turn's sheet is long enough to fold.
    static func folds(_ steps: [TurnStepSnapshot], groups: [TurnGroup]) -> Bool {
        turnActivityRows(steps, groups: groups).count > rowThreshold
    }

    static func isLookup(_ item: RailDisplayRow<TurnStepSnapshot>) -> Bool {
        guard item.row.kind == .tool, item.row.phase == .completed, item.retried.isEmpty else { return false }
        return item.members.allSatisfy { [.read, .search, .web, .image, .document].contains($0.icon) }
    }

    /// The rows of an open section with runs of lookups gathered: `.rows` of one item each, or one
    /// `.lookups` item for a run of at least `lookupRun`.
    static func items(_ rows: [RailDisplayRow<TurnStepSnapshot>], folding: Bool) -> [TurnSheetItem] {
        guard folding else { return rows.map { .row($0) } }
        var items: [TurnSheetItem] = []
        var run: [RailDisplayRow<TurnStepSnapshot>] = []
        func flush() {
            if run.count >= lookupRun { items.append(.lookups(run)) } else { items += run.map { .row($0) } }
            run = []
        }
        for row in rows {
            if isLookup(row) { run.append(row) } else { flush(); items.append(.row(row)) }
        }
        flush()
        return items
    }
}

enum TurnSheetItem: Identifiable {
    case row(RailDisplayRow<TurnStepSnapshot>)
    case lookups([RailDisplayRow<TurnStepSnapshot>])

    var id: String {
        switch self {
        case .row(let item): item.id
        case .lookups(let rows): "lookups-\(rows[0].id)"
        }
    }
}

extension EnvironmentValues {
    /// The sheet of a long turn: settled sections fold to their summary, lookups gather.
    @Entry var railSheetOutline = false
}

/// A rail group on the activity sheet. A short turn shows it as a titled list; a long one folds it to one
/// line with its summary unless it runs, kept a failure nobody retried, or the reader opened it.
struct TurnSheetSection: View {
    let model: RailDisplayProjection<TurnStepSnapshot>
    let facts: TurnRailGroupFacts
    let collapses: Bool
    var mode: MokunSurfaceMode = .chat
    @Environment(\.railSheetOutline) private var outline
    @Environment(\.railSectionShowsTime) private var showsTime
    @State private var readerOpen: Bool?
    @State private var lookupsOpen: Set<String> = []

    private var rows: [RailDisplayRow<TurnStepSnapshot>] { Array(model.visibleRows(revealingAll: true)) }
    private var keepsFailure: Bool { rows.contains { $0.row.phase == .failed } }
    private var titled: Bool { collapses && (facts.isLive || !facts.historySteps.isEmpty) }
    private var open: Bool { readerOpen ?? (!outline || facts.isLive || keepsFailure) }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            if titled {
                if outline {
                    Button {
                        Haptics.selection()
                        withTransaction(Transaction(animation: nil)) { readerOpen = !open }
                    } label: {
                        TimelineView(.periodic(from: .now, by: facts.isLive ? 1 : 3600)) { context in
                            outlineHeader(now: context.date)
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityValue(open ? String(localized: "Expanded") : String(localized: "Collapsed"))
                } else {
                    TimelineView(.periodic(from: .now, by: facts.isLive ? 1 : 3600)) { context in
                        subhead(now: context.date)
                    }
                }
            }
            if open || !titled {
                sectionRows.padding(.leading, titled && outline ? TurnSheetMetrics.textInset : 0)
            }
        }
        .animation(CompanionMotion.quick, value: model.rows.count + model.pulses.count)
    }

    /// A live section names no failure count: its retry may still run, and the failed row says it.
    private func titleParts(_ shipped: RailHeader) -> [TurnGroup.HeaderPart] {
        let parts = facts.isLive ? shipped.title.filter { !$0.isFailed } : shipped.title
        return parts.isEmpty && facts.isLive ? [TurnGroup.HeaderPart(text: String(localized: "Working"))] : parts
    }

    /// A short turn's section title: its headline and time over the rows.
    private func subhead(now: Date) -> some View {
        let shipped = facts.header(now: now, expanded: true, hasFoldedRows: false)
        // A thought in flight is the sheet's live line below the rows; the header keeps only its time.
        let trailing = (showsTime ? sectionTime(now: now) : nil) ?? ""
        return HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
            ExploreCollapseSummaryText(parts: titleParts(shipped), style: .section)
            Spacer(minLength: 0)
            if !trailing.isEmpty { timeText(trailing) }
        }
        .padding(.top, CompanionSpace.s4)
        .padding(.bottom, CompanionSpace.s2)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isHeader)
    }

    /// A long turn's section line: its state, headline and (shut) what it did, the time and the chevron.
    private func outlineHeader(now: Date) -> some View {
        let shipped = facts.header(now: now, expanded: true, hasFoldedRows: false)
        let summary = facts.header(now: now, expanded: true, hasFoldedRows: true).chipsLine
        let trailing = sectionTime(now: now) ?? ""
        return HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s12) {
            outlineGlyph.frame(width: TurnSheetMetrics.glyphColumn)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                ExploreCollapseSummaryText(parts: titleParts(shipped), style: open ? .sectionOpen : .sectionShut, lines: 2)
                if !open, !summary.isEmpty, summary != shipped.title {
                    ExploreCollapseSummaryText(parts: summary, style: .chips)
                }
            }
            Spacer(minLength: 0)
            if !trailing.isEmpty { timeText(trailing) }
            Image(systemName: open ? "chevron.down" : "chevron.right")
                .companionFont(MokunType.railChevron)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .padding(.vertical, TurnSheetMetrics.rowVertical)
        .frame(minHeight: OpaqueChromeMetrics.side)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private var outlineGlyph: some View {
        if facts.isLive {
            TurnRunningDot()
        } else if keepsFailure {
            Image(systemName: "exclamationmark.circle")
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.danger)
        } else {
            Image(systemName: facts.summaryIconName)
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    /// The section's own time, "18m 40s": the header's time chip reads "Worked …", which beside a
    /// section title says the verb once too often.
    private func sectionTime(now: Date) -> String? {
        guard let ms = turnElapsedMs(facts.steps, now: now), ms >= 1000 else { return nil }
        return formatTurnElapsed(ms)
    }

    private func timeText(_ text: String) -> some View {
        Text(text)
            .companionFont(MokunType.railDetail)
            .monospacedDigit()
            .foregroundStyle(MokunTheme.railInk)
            .fixedSize()
    }

    private var sectionRows: some View {
        let items = TurnSheetOutline.items(rows, folding: outline)
        return VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            ForEach(Array(items.enumerated()), id: \.element.id) { index, item in
                if index > 0 { TurnSheetSeparator() }
                switch item {
                case .row(let row): sheetRow(row)
                case .lookups(let run): lookups(run)
                }
            }
            ForEach(Array(model.pulses.enumerated()), id: \.element.id) { index, pulse in
                if index > 0 || !items.isEmpty { TurnSheetSeparator() }
                TurnCursorLiveActionLine(step: pulse.step, thoughts: pulse.thoughts, mode: mode)
            }
        }
    }

    @ViewBuilder
    private func sheetRow(_ row: RailDisplayRow<TurnStepSnapshot>) -> some View {
        let line = TurnRailLine(item: row, mode: mode)
        if line.drawsOwnSheetPadding {
            line
        } else {
            line.padding(.vertical, TurnSheetMetrics.rowVertical)
        }
    }

    /// A run of reads and searches as one line; a tap lays its rows out in place.
    @ViewBuilder
    private func lookups(_ run: [RailDisplayRow<TurnStepSnapshot>]) -> some View {
        let id = run[0].id
        if lookupsOpen.contains(id) {
            VStack(alignment: .leading, spacing: CompanionSpace.s0) {
                ForEach(Array(run.enumerated()), id: \.element.id) { index, row in
                    if index > 0 { TurnSheetSeparator() }
                    sheetRow(row)
                }
            }
        } else {
            Button {
                Haptics.selection()
                withTransaction(Transaction(animation: nil)) { _ = lookupsOpen.insert(id) }
            } label: {
                HStack(spacing: CompanionSpace.s12) {
                    Image(systemName: "doc.text.magnifyingglass")
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: TurnSheetMetrics.glyphColumn)
                    Text("Read and searched, \(run.reduce(0) { $0 + $1.row.count }) steps",
                         comment: "Activity sheet: consecutive read and search steps folded into one line; a tap lists them")
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(CompanionTheme.ink)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.down")
                        .companionFont(MokunType.railChevron)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: OpaqueChromeMetrics.side)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}
