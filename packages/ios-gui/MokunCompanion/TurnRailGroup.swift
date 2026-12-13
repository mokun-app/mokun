import SwiftUI
import MokunGUIKit

/// The one rail row of a turn: glyph, title with the chevron after it, then diff and the clock or time
/// chip at the trailing edge. Open while the turn runs,
/// closed once it is done; its steps, thoughts included, sit indented on a hairline. The headline (plan
/// item or the model's description) is always the title; a thought in flight shows as its clock at the
/// right edge, never in place of the title.
struct TurnCollapsedExploreGroup: View {
    let steps: [TurnStepSnapshot]
    /// The runtime group behind this run — its header text; absent for a run it formed no group for.
    var group: TurnGroup? = nil
    /// The runtime's fold verdict: under two tool steps the rows stay plain, with no header.
    var collapses: Bool = true
    var isLiveTrailingGroup: Bool = false
    var mode: MokunSurfaceMode = .chat
    @Environment(\.railPlacement) private var placement
    /// The reader's choice; until then a running group is open and a finished one closed. On the
    /// activity sheet a group is a section that is always open: the sheet is where the steps are read.
    /// A choice made while the group is live lasts only until it settles (then it falls back to shut).
    @State private var userExpanded: Bool?
    @State private var choiceMadeLive = false
    /// "+N more" was tapped: every row of the live group stays open. The timeline's ForEach keys
    /// this view by its group id, so the choice outlives re-renders for the rest of the turn.
    @State private var revealedAll = false
    /// "Expand all": every row that has an expand body shows it.
    @State private var bodies = RailBodies()
    private let railMetrics = RailMetrics()

    private var expanded: Bool { userExpanded ?? (isLiveTrailingGroup || opensForFailure) }
    /// A settled group that left a failure nobody retried opens by itself.
    private var opensForFailure: Bool {
        !isLiveTrailingGroup && group?.chips.contains(where: \.isFailed) == true
    }
    private var facts: TurnRailGroupFacts { TurnRailGroupFacts(steps: steps, group: group, isLive: isLiveTrailingGroup) }
    private var historySteps: [TurnStepSnapshot] { facts.historySteps }
    private var showsHeader: Bool { collapses && (isLiveTrailingGroup || !historySteps.isEmpty) }

    private func railLine(_ item: RailDisplayRow<TurnStepSnapshot>) -> some View {
        TurnRailLine(item: item, mode: mode)
    }

    var body: some View {
        let model = RailDisplay.project(
            railProjectionSteps(in: steps, live: isLiveTrailingGroup), live: isLiveTrailingGroup, group: group)
        if placement == .sheet {
            TurnSheetSection(model: model, facts: facts, collapses: collapses, mode: mode)
        } else {
            transcriptBody(model)
        }
    }

    private func transcriptBody(_ model: RailDisplayProjection<TurnStepSnapshot>) -> some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if showsHeader { header(hasFoldedRows: model.foldedSteps > 0 && !revealedAll) }
            if showsHeader, !expanded, !isLiveTrailingGroup, let card = steps.last(where: { $0.browser?.card != nil })?.browser?.card {
                BrowserStepCardRow(card: card)
                    .padding(.leading, CompanionSpace.s4)
            }
            if expanded, showsHeader {
                body(model, chipsLine: group?.header(
                    runningThoughtLabel: nil, expanded: true, hasFoldedRows: model.foldedSteps > 0 && !revealedAll
                ).chipsLine ?? [])
            }
            if !collapses { plainRows(model) }
        }
        // A row appended to the open live group fades in once (quick); the group opening or folding,
        // by the reader's tap or because the turn settled, runs in `standard` and wins when both change.
        .animation(CompanionMotion.quick, value: RailAppendKey(model))
        .animation(CompanionMotion.standard, value: expanded)
        .onChange(of: isLiveTrailingGroup) { wasLive, isLive in
            guard wasLive, !isLive else { return }
            if choiceMadeLive { userExpanded = nil }
            choiceMadeLive = false
            revealedAll = false
            bodies = RailBodies()
        }
    }

    /// A run the runtime does not fold: its rows sit in the turn like any other, with no header or rule.
    @ViewBuilder
    private func plainRows(_ model: RailDisplayProjection<TurnStepSnapshot>) -> some View {
        ForEach(model.visibleRows(revealingAll: true)) { railLine($0) }
        ForEach(model.pulses) { pulse in
            TurnCursorLiveActionLine(step: pulse.step, thoughts: pulse.thoughts, mode: mode)
        }
    }

    /// The rows of an open group start where the header's glyph column starts, right of a hairline that runs
    /// down from under the header glyph's centre, clear of the rows' chevrons; the activity chips are the first line.
    private func body(_ model: RailDisplayProjection<TurnStepSnapshot>, chipsLine: [TurnGroup.HeaderPart]) -> some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if !chipsLine.isEmpty {
                ExploreCollapseSummaryText(parts: chipsLine, style: .chips)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if !revealedAll, model.foldedSteps > 0 {
                TurnFoldedRowsButton(count: model.foldedSteps) {
                    Haptics.selection()
                    // Revealed rows are not new rows: they appear without an entrance of their own.
                    withTransaction(Transaction(animation: nil)) { revealedAll = true }
                }
            }
            ForEach(model.visibleRows(revealingAll: revealedAll)) { railLine($0).transition(.opacity) }
            ForEach(model.pulses) { pulse in
                TurnCursorLiveActionLine(step: pulse.step, thoughts: pulse.thoughts, mode: mode)
                    .transition(.opacity)
            }
        }
        .environment(\.railBodies, bodies)
        .padding(.leading, railMetrics(TurnActivityMetrics.railIndent))
        .background(alignment: .leading) {
            Rectangle()
                .fill(MokunTheme.borderSoft)
                .frame(width: 1)
                .padding(.leading, railMetrics(TurnActivityMetrics.hairlineInset))
                .accessibilityHidden(true)
        }
        .transition(RailHeightReveal())
    }

    /// A tap opens or shuts the group; shutting it also shuts the bodies "Expand all" opened.
    private func headerTapped() {
        Haptics.selection()
        if expanded, bodies.open { bodies = RailBodies(generation: bodies.generation + 1, open: false) }
        userExpanded = !expanded
        choiceMadeLive = isLiveTrailingGroup
    }

    /// Opens the group, reveals its folded rows and opens every body, through the one `railBodies` signal.
    private func expandAll() {
        Haptics.selection()
        withTransaction(Transaction(animation: nil)) {
            revealedAll = true
            bodies = RailBodies(generation: bodies.generation + 1, open: true)
        }
        userExpanded = true
        choiceMadeLive = isLiveTrailingGroup
    }

    private func header(hasFoldedRows: Bool) -> some View {
        Button(action: headerTapped) {
            // One view identity live or settled; a settled group's clock has nothing to tick.
            TimelineView(.periodic(from: .now, by: isLiveTrailingGroup ? 1 : 3600)) { context in
                headerLine(now: context.date, hasFoldedRows: hasFoldedRows)
            }
        }
        .buttonStyle(.plain)
        .contextMenu { Button("Expand all", action: expandAll) }
        .accessibilityAction(named: Text("Expand all"), expandAll)
        .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
    }

    private func headerLine(now: Date, hasFoldedRows: Bool) -> some View {
        let shipped = facts.header(now: now, expanded: expanded, hasFoldedRows: hasFoldedRows)
        let parts = shipped.title.isEmpty && isLiveTrailingGroup
            ? [TurnGroup.HeaderPart(text: String(localized: "Working"))] : shipped.title
        let trailing = facts.trailingText(shipped, now: now)
        let summaryKey = parts.map(\.text).joined(separator: "|")
        return TurnAlignedRow(disclosure: TurnDisclosure(expanded: expanded)) {
            headerGlyph
        } content: {
            HStack(alignment: .center, spacing: CompanionSpace.s8) {
                // The title cross-fades only when its text really changes.
                ZStack(alignment: .leading) {
                    ExploreCollapseSummaryText(parts: parts, style: .title)
                        .id(summaryKey)
                        .transition(.opacity)
                }
                .animation(CompanionMotion.quick, value: summaryKey)
                if let clock = shipped.clock {
                    Text(clock)
                        .companionFont(MokunType.railDetail)
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .foregroundStyle(MokunTheme.railInk)
                        .lineLimit(1)
                        .fixedSize()
                        .animation(CompanionMotion.quick, value: clock)
                        .transition(.opacity)
                }
            }
        } trailing: {
            headerCluster(trailing: trailing, showsDiff: shipped.showsDiff)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel((parts.map(\.text) + [shipped.clock, trailing].compactMap { $0 }).joined(separator: ", "))
    }

    /// The header's trailing cluster: the summed diff (only while rows hide, else each row says its own),
    /// then the time chip or the turn's elapsed time, right-aligned with tabular digits. The digits change
    /// in place (quick); its appearing fades in `standard`.
    private func headerCluster(trailing: String?, showsDiff: Bool) -> some View {
        let diffs = aggregateDiffStats(from: historySteps)
        return HStack(alignment: .center, spacing: CompanionSpace.s8) {
            if showsDiff {
                DiffStatBadges(additions: diffs.additions, deletions: diffs.deletions)
                    .fixedSize()
            }
            ZStack(alignment: .trailing) {
                if let trailing {
                    Text(trailing)
                        .companionFont(MokunType.railDetail)
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .foregroundStyle(MokunTheme.railInk)
                        .lineLimit(1)
                        .fixedSize()
                        .transition(.opacity)
                }
            }
            .animation(CompanionMotion.quick, value: trailing)
            .animation(CompanionMotion.standard, value: trailing == nil)
        }
        .animation(CompanionMotion.quick, value: showsDiff)
        .layoutPriority(1)
    }

    /// A plan-item group wears a half-filled accent circle while live and a check once settled; any
    /// other live group spins.
    private var headerGlyph: some View {
        ZStack { headerGlyphBranch }
            .animation(CompanionMotion.quick, value: isLiveTrailingGroup)
    }

    @ViewBuilder
    private var headerGlyphBranch: some View {
        if isLiveTrailingGroup, group?.todo != nil {
            Image(systemName: "circle.lefthalf.filled")
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.accent)
                .railGlyphFrame()
                .accessibilityHidden(true)
                .transition(.opacity)
        } else if isLiveTrailingGroup {
            TurnRunningDot().transition(.opacity)
        } else {
            Image(systemName: facts.summaryIconName)
                .companionFont(MokunType.railGlyph)
                .foregroundStyle(MokunTheme.inkMuted)
                .railGlyphFrame()
                .transition(.opacity)
        }
    }
}

/// Collapse summary, always one line. `title` is the headline in the secondary ink; `chips` is the
/// activity line under an open header, in rail ink at caption size. Failed chips stay in the danger tone.
struct ExploreCollapseSummaryText: View {
    /// `section` is a short turn's section title on the activity sheet; `sectionOpen` / `sectionShut` a long
    /// turn's section line, open or folded.
    enum Style { case title, chips, section, sectionOpen, sectionShut }

    let parts: [TurnGroup.HeaderPart]
    var style: Style = .title
    var lines = 1

    private var font: CompanionFont {
        switch style {
        case .title, .sectionShut: MokunType.railTitle
        case .sectionOpen: CompanionTheme.chrome(MokunType.railTitleSize, weight: .semibold).followingChatText()
        case .section: MokunType.railSection
        case .chips: MokunType.railDetail
        }
    }

    var body: some View {
        Text(attributedSummary)
            .companionFont(font)
            .monospacedDigit()
            .contentTransition(style == .chips ? .numericText() : .identity)
            .animation(CompanionMotion.quick, value: parts.map(\.text))
            .lineLimit(lines)
            .truncationMode(.tail)
    }

    private var attributedSummary: AttributedString {
        let muted = switch style {
        case .chips: MokunTheme.railInk
        case .sectionOpen, .sectionShut: CompanionTheme.ink
        case .title, .section: MokunTheme.inkSecondary
        }
        let danger = MokunTheme.danger
        var result = AttributedString()
        for (index, part) in parts.enumerated() {
            if index > 0 {
                var sep = AttributedString(", ")
                sep.foregroundColor = MokunTheme.railInk
                result.append(sep)
            }
            var chunk = AttributedString(part.text)
            chunk.foregroundColor = part.isFailed ? danger : muted
            result.append(chunk)
        }
        return result
    }
}

/// What a live group animates with `quick`: rows or pulses coming and going, or leaving the live window. A count and the last ids,
/// not the id lists, so a streaming tick costs a few comparisons.
private struct RailAppendKey: Equatable {
    let rows: Int
    let pulses: Int
    let visibleFrom: Int
    let folded: Int
    let lastRow: String?
    let lastPulse: String?

    init<Step: RailSnapshot & Equatable>(_ model: RailDisplayProjection<Step>) {
        rows = model.rows.count
        pulses = model.pulses.count
        visibleFrom = model.visibleFrom
        folded = model.foldedSteps
        lastRow = model.rows.last.map { String(describing: $0.id) }
        lastPulse = model.pulses.last.map { String(describing: $0.id) }
    }
}
