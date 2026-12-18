import SwiftUI
import MokunGUIKit

/// Folding group header: the headline (plan item or the model's description) is the title and never
/// changes for a thought in flight, whose clock trails at the right edge while the group is shut.
/// When the group settles it folds back to the density default, dropping what the user chose live.
/// A shut group never opens by itself: it does not paint the live thought body under the header.
/// When `forcePlainRows` is set (fewer than 2 tools), skip the accordion
/// entirely and paint the steps as normal rows — rails start at 2+ tools.
struct TurnCollapsedExploreGroup: View {
    /// Segment id — anchored on the group's first step, stable for the whole turn.
    let groupId: String
    let steps: [TurnStepSnapshot]
    /// The runtime group behind this run — its header text; absent for a run it formed no group for.
    var group: TurnGroup? = nil
    var isLiveTrailingGroup: Bool = false
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
    var forcePlainRows: Bool = false
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.chatToolDensity) private var density
    @State private var expanded = false
    /// The density default seeds `expanded` once; a re-appearing lazy row keeps the user's choice.
    @State private var didSeedExpansion = false
    /// "+N more" was clicked: every row of a live group stays open.
    @State private var revealedAll = false
    /// ⌥-click on the header: every row that has an expand body shows it.
    @State private var bodies = RailBodies()
    @State private var headerHovered = false

    /// Everything the group derives from `steps`, computed once per body —
    /// the header, icon, diff badge and animation key would otherwise each
    /// re-derive the history lists (10–15 passes per body on a 300-step rail).
    private struct Derived {
        let visibleLiveThinking: TurnStepSnapshot?
        let historySteps: [TurnStepSnapshot]
        /// The group as rows (`RailDisplay.project`); its pulses paint below the answer, in the chrome.
        let rail: RailDisplayProjection<TurnStepSnapshot>
        /// Header omits thinking while the live block owns the duration (one label).
        let headerSourceSteps: [TurnStepSnapshot]
        /// In-flight tools are NEVER painted inline here — ConversationTurnChrome
        /// owns their rows *below* the streaming answer. Rendering them under
        /// the tool group left "Creating…" stuck above new LLM text.
        let hasInlineRunningTools: Bool
    }

    private var derived: Derived {
        // Thinking is live only for the trailing group — an older group's thought
        // can never still be running, and treating it as live would tick its total.
        // Tools in flight suppress the thinking stream (chrome trail owns tools).
        let live = shouldStreamLiveThinking(isLiveTrailingGroup: isLiveTrailingGroup, steps: steps)
            ? liveThinkingStep(in: steps)
            : nil
        var history = collapsedHistorySteps(in: steps)
        if let live { history = history.filter { $0.id != live.id } }
        return Derived(
            visibleLiveThinking: live,
            historySteps: history,
            rail: RailDisplay.project(
                railProjectionSteps(in: steps, live: isLiveTrailingGroup),
                live: isLiveTrailingGroup,
                group: group
            ),
            headerSourceSteps: live == nil ? history : history.filter { $0.kind != .thinking },
            hasInlineRunningTools: isLiveTrailingGroup && !liveRunningSteps(in: steps).isEmpty
        )
    }

    /// A group that ran under a plan item wears the item's glyph: a check once settled; while it is
    /// the live trailing group the header draws a breathing dot instead of a symbol.
    private func summaryIconName(for headerSourceSteps: [TurnStepSnapshot]) -> String {
        if group?.todo != nil { return "checkmark.circle" }
        return Self.toolSummaryIconName(for: headerSourceSteps)
    }

    /// A settled group that left a failure nobody retried opens by itself.
    private var opensForFailure: Bool {
        !isLiveTrailingGroup && group?.chips.contains(where: \.isFailed) == true
    }

    private static func toolSummaryIconName(for headerSourceSteps: [TurnStepSnapshot]) -> String {
        let hasWrite = headerSourceSteps.contains { $0.icon == .write }
        let hasRead = headerSourceSteps.contains { $0.icon == .read || $0.icon == .image }
        let hasWeb = headerSourceSteps.contains { $0.icon == .web || $0.icon == .search }
        let hasMcp = headerSourceSteps.contains { $0.icon == .mcp || ($0.toolName?.hasPrefix("mcp_") ?? false) }
        if hasWrite { return "pencil.line" }
        if hasRead { return "doc.text.magnifyingglass" }
        if hasWeb { return "globe" }
        if hasMcp { return MokunSymbol.mcp }
        if headerSourceSteps.contains(where: { $0.kind == .thinking }) { return "brain" }
        return "list.bullet.rectangle"
    }

    /// A plain click opens or shuts the group; ⌥-click opens it with its folded rows and every body, or
    /// shuts it when it is already open that way.
    private func headerClicked() {
        if NSEvent.modifierFlags.contains(.option) {
            setEverything(open: !(expanded && bodies.open))
        } else {
            if expanded, bodies.open { bodies = RailBodies(generation: bodies.generation + 1, open: false) }
            expanded.toggle()
            TurnGroupExpansion.remember(expanded, for: groupId, groupIsLive: isLiveTrailingGroup)
        }
    }

    private func setEverything(open: Bool) {
        if open { revealAllRows() }
        bodies = RailBodies(generation: bodies.generation + 1, open: open)
        expanded = open
        TurnGroupExpansion.remember(open, for: groupId, groupIsLive: isLiveTrailingGroup)
    }

    private func revealAllRows() {
        // Revealed rows are not new: they appear in place, with no entrance of their own.
        withTransaction(Transaction(animation: nil)) { revealedAll = true }
        TurnGroupExpansion.revealAll(groupId, groupIsLive: isLiveTrailingGroup)
    }

    var body: some View {
        let model = derived
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if forcePlainRows {
                plainRows(model)
            } else {
                collapsedRail(model)
            }
        }
        .closesLiveThoughtWindowWithoutAnimation(model.visibleLiveThinking?.id)
        .animation(
            MokunMotion.standard,
            value: expanded
        )
        .animation(
            (reduceMotion || !isLiveTrailingGroup) ? nil : MokunMotion.quick,
            value: TurnRailKey(
                count: model.rail.rows.count, last: model.rail.rows.last?.id, extra: model.rail.foldedSteps
            )
        )
        .animation(
            (reduceMotion || !isLiveTrailingGroup) ? nil : MokunMotion.standard,
            value: TurnRailKey(
                count: forcePlainRows ? 1 : 0, last: model.visibleLiveThinking?.id,
                extra: model.hasInlineRunningTools ? 1 : 0
            )
        )
        .onAppear {
            guard !didSeedExpansion else { return }
            didSeedExpansion = true
            revealedAll = TurnGroupExpansion.revealsAll(groupId, groupIsLive: isLiveTrailingGroup)
            if let chosen = TurnGroupExpansion.choice(for: groupId, groupIsLive: isLiveTrailingGroup) {
                expanded = chosen
            } else if density.expandsGroupsByDefault || opensForFailure {
                expanded = true
            }
        }
        .onChange(of: isLiveTrailingGroup) { wasLive, isLive in
            guard wasLive, !isLive else { return }
            TurnGroupExpansion.settle(groupId)
            withAnimation(reduceMotion ? nil : MokunMotion.standard) {
                expanded = density.expandsGroupsByDefault || opensForFailure
                revealedAll = false
                bodies = RailBodies()
            }
        }
    }

    @ViewBuilder
    private func plainRows(_ model: Derived) -> some View {
        ForEach(model.rail.rows) { railRow($0) }
        if let live = model.visibleLiveThinking {
            TurnLiveThinkingBlock(steps: steps, reasoning: live.reasoning)
        }
    }

    @ViewBuilder
    private func railRow(_ item: RailDisplayRow<TurnStepSnapshot>) -> some View {
        if item.row.kind == .agent {
            TurnAgentRailRow(item: item)
        } else if item.row.kind == .run, item.run != nil {
            TurnRunRailRow(item: item, bodiesDeferred: bodiesDeferred, onNeedHeavyBodies: onNeedHeavyBodies)
        } else if let card = item.step.browser?.card, card.drawsAsCard {
            BrowserStepCardView(card: card)
        } else {
            toolLine(item)
        }
    }

    private func toolLine(_ item: RailDisplayRow<TurnStepSnapshot>) -> some View {
        TurnCursorStepLine(
            step: item.step,
            mode: mode,
            submitTopic: submitTopic,
            bodiesDeferred: bodiesDeferred,
            onNeedHeavyBodies: onNeedHeavyBodies,
            mergedDetail: item.mergedDetail,
            thoughts: item.thoughts,
            members: item.members,
            retried: item.retried
        )
    }

    @ViewBuilder
    private func collapsedRail(_ model: Derived) -> some View {
        // One header view for every state (shut or open, thought live or not): a tap always animates
        // its chevron. Only a shut group with a thought in flight ticks its clock, once a second.
        let clocked = expanded ? nil : model.visibleLiveThinking
        let hasFoldedRows = model.rail.foldedSteps > 0 && !revealedAll
        if clocked != nil || !model.headerSourceSteps.isEmpty {
            TimelineView(TurnHeaderClock(ticking: clocked != nil)) { context in
                let source = clocked.map { model.historySteps + [$0] } ?? model.headerSourceSteps
                header(source, thoughtLabel: clocked == nil ? nil : TurnThinkingDuration.label(for: source, now: max(context.date, .now - 1)), hasFoldedRows: hasFoldedRows)
            }
        }

        // A finished, folded group keeps its last page preview under the header; opened, it is in its row.
        if !expanded, !isLiveTrailingGroup,
           let card = steps.last(where: { $0.browser?.card?.drawsAsCard == true })?.browser?.card {
            BrowserStepCardView(card: card)
        }

        let chipsLine = expanded ? (group?.header(runningThoughtLabel: nil, expanded: true, hasFoldedRows: hasFoldedRows).chipsLine ?? []) : []
        if expanded, !(model.rail.rows.isEmpty && chipsLine.isEmpty && model.visibleLiveThinking == nil) {
            openRows(model, chipsLine: chipsLine)
                .transition(RailReveal())
        }
    }

    /// The rows of an open group start where the header's glyph column starts, right of a hairline that runs
    /// down from under the header glyph's centre, clear of the rows' chevrons.
    private func openRows(_ model: Derived, chipsLine: [TurnGroup.HeaderPart]) -> some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if !chipsLine.isEmpty {
                ExploreCollapseSummaryText(parts: chipsLine, fontSize: fontSize, style: .chips)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.leading, TurnActivityMetrics.gutterWidth)
                    .contentTransition(.numericText())
                    .animation(MokunMotion.quick, value: chipsLine.map(\.text))
            }
            if !revealedAll, model.rail.foldedSteps > 0 {
                TurnFoldedRowsButton(count: model.rail.foldedSteps, reveal: revealAllRows)
            }
            ForEach(model.rail.visibleRows(revealingAll: revealedAll)) { item in
                railRow(item)
                    .transition(.opacity)
            }
            if let live = model.visibleLiveThinking {
                TurnLiveThinkingBlock(steps: steps, reasoning: live.reasoning)
                    .transition(.opacity)
            }
        }
        .environment(\.railBodies, bodies)
        .padding(.leading, TurnActivityMetrics.railIndent)
        .background(alignment: .leading) {
            Rectangle()
                .fill(MokunTheme.borderSoft)
                .frame(width: 1)
                .padding(.leading, TurnActivityMetrics.hairlineInset)
                .accessibilityHidden(true)
        }
    }

    /// Collapse header — the single place a group prints its thinking total.
    @ViewBuilder
    private func header(_ headerSourceSteps: [TurnStepSnapshot], thoughtLabel: String?, hasFoldedRows: Bool) -> some View {
        // The runtime's header text; only the clock of a thought in flight is drawn here.
        let shipped = group?.header(runningThoughtLabel: thoughtLabel, expanded: expanded, hasFoldedRows: hasFoldedRows)
            ?? RailHeader(
                title: [], clock: thoughtLabel, trailing: nil, chipsLine: [],
                showsDiff: RailHeader.showsDiff(expanded: expanded, hasFoldedRows: hasFoldedRows)
            )
        let parts = shipped.title.isEmpty
            ? [TurnGroup.HeaderPart(text: String(localized: "\(headerSourceSteps.count) steps"))]
            : shipped.title
        let trailing = shipped.trailing
        // A title that is itself the clock (no headline, no chips) changes digits, it does not cross-fade.
        let summaryKey = thoughtLabel != nil && shipped.clock == nil ? "clock" : parts.map(\.text).joined(separator: "|")
        Button(action: headerClicked) {
            TurnAlignedRow(disclosure: TurnDisclosure(expanded: expanded, hovered: headerHovered)) {
                headerGlyph(headerSourceSteps)
            } content: {
                // One line: the summary truncates; the clock right after it and the cluster (diff,
                // trailing text) never wrap.
                HStack(alignment: .center, spacing: 8) {
                    ExploreCollapseSummaryText(parts: parts, fontSize: fontSize, style: .title)
                        .contentTransition(.opacity)
                        .animation(MokunMotion.quick, value: summaryKey)
                    if let clock = shipped.clock {
                        Text(clock)
                            .font(MokunType.chatCaption(fontSize))
                            .monospacedDigit()
                            .foregroundStyle(MokunTheme.railInk)
                            .lineLimit(1)
                            .fixedSize()
                            .contentTransition(.numericText())
                            .animation(MokunMotion.quick, value: clock)
                            .transition(.opacity)
                    }
                    Spacer(minLength: 0)
                    headerCluster(headerSourceSteps, trailing: trailing, showsDiff: shipped.showsDiff)
                }
                .animation(MokunMotion.standard, value: shipped.clock == nil)
                .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .turnRowHover()
        .onHover { headerHovered = $0 }
        .contextMenu { Button("Expand all") { setEverything(open: true) } }
        .accessibilityAction(named: Text("Expand all")) { setEverything(open: true) }
        .accessibilityLabel((parts.map(\.text) + [shipped.clock, trailing].compactMap { $0 }).joined(separator: ", "))
        .accessibilityHint(expanded ? String(localized: "Collapse steps") : String(localized: "Expand steps"))
    }

    private func headerGlyph(_ headerSourceSteps: [TurnStepSnapshot]) -> some View {
        Group {
            if group?.todo != nil, isLiveTrailingGroup {
                MokunPulseDot(tint: MokunTheme.todoProgress, size: TurnActivityMetrics.iconSize * 0.6, style: .breathing)
            } else {
                MokunSymbolImage(
                    name: summaryIconName(for: headerSourceSteps),
                    pointSize: TurnActivityMetrics.iconSize - 1,
                    weight: .medium
                )
                .foregroundStyle(MokunTheme.railInk)
            }
        }
        .frame(width: TurnActivityMetrics.iconSize, height: TurnActivityMetrics.iconSize)
    }

    /// The header's trailing cluster: the summed diff (only while rows hide, else each row says its own),
    /// then the time chip. The digits grow leftwards, so only a truncated title reflows; the time fades
    /// in and out in `standard`, its digits change in `quick`.
    private func headerCluster(
        _ headerSourceSteps: [TurnStepSnapshot], trailing: String?, showsDiff: Bool
    ) -> some View {
        let diffs = aggregateDiffStats(from: headerSourceSteps)
        return HStack(alignment: .center, spacing: 8) {
            if showsDiff {
                DiffStatBadges(additions: diffs.additions, deletions: diffs.deletions)
                    .fixedSize()
                    .contentTransition(.numericText())
                    .animation(MokunMotion.standard, value: "\(diffs.additions)|\(diffs.deletions)")
            }
            if let trailing {
                Text(trailing)
                    .font(MokunType.chatCaption(fontSize))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.railInk)
                    .lineLimit(1)
                    .fixedSize()
                    .contentTransition(.numericText())
                    .transition(.opacity)
            }
        }
        .animation(MokunMotion.standard, value: trailing == nil)
        .animation(MokunMotion.quick, value: trailing)
        .layoutPriority(1)
        .animation(MokunMotion.quick, value: showsDiff)
    }
}

/// Collapse summary — always one line; overflow truncates with ellipsis.
/// Failed chips stay danger-red via AttributedString (HStack-of-Texts wrapped).
struct ExploreCollapseSummaryText: View {
    /// `title` is the header's headline in the secondary ink; `chips` is the activity line under an
    /// open header, in rail ink at caption size.
    enum Style { case title, chips }

    let parts: [TurnGroup.HeaderPart]
    let fontSize: Double
    var style: Style = .title

    var body: some View {
        Text(attributedSummary)
            .font(style == .title ? MokunType.chatUi(fontSize, weight: .medium) : MokunType.chatCaption(fontSize))
            .monospacedDigit()
            .lineLimit(1)
            .truncationMode(.tail)
    }

    private var attributedSummary: AttributedString {
        let muted = style == .title ? MokunTheme.inkSecondary : MokunTheme.railInk
        let separatorInk = MokunTheme.railInk
        let danger = MokunTheme.danger
        var result = AttributedString()
        for (index, part) in parts.enumerated() {
            if index > 0 {
                var sep = AttributedString(", ")
                sep.foregroundColor = separatorInk
                result.append(sep)
            }
            var chunk = AttributedString(part.text)
            chunk.foregroundColor = part.isFailed ? danger : muted
            result.append(chunk)
        }
        return result
    }
}
