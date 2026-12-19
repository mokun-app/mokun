import SwiftUI
import MokunGUIKit

/// Folding group: every group, one tool or many, is one header line that opens to its beats.
/// The headline (plan item or the model's description) is the title; with none, the group's one call or
/// its thinking. Every group starts at the density default, the live one included; while it is live and
/// shut the header names what happens now (the running call, else the thinking clock) and nothing else
/// says it. When it settles it folds back to the density default, dropping what the user chose live.
/// A shut group never opens by itself.
struct TurnCollapsedExploreGroup: View {
    /// Segment id — anchored on the group's first step, stable for the whole turn.
    let groupId: String
    let steps: [TurnStepSnapshot]
    /// The runtime group behind this run — its header text; absent for a run it formed no group for.
    var group: TurnGroup? = nil
    var isLiveTrailingGroup: Bool = false
    var mode: MokunSurfaceMode = .code
    var submitTopic: SubmitTopic? = nil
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
        /// The group as beats (`RailBeatsDisplay.project`): the running thought and the running tools are in them.
        let rail: RailBeatsDisplayProjection<TurnStepSnapshot>
        /// The header sums finished steps only; what is in flight is named by the live line.
        let headerSourceSteps: [TurnStepSnapshot]
    }

    private var derived: Derived {
        Derived(
            rail: RailBeatsDisplay.project(BrowserStepFold.hidingFolded(steps), live: isLiveTrailingGroup, group: group),
            headerSourceSteps: collapsedHistorySteps(in: steps)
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
        guard !isLiveTrailingGroup else { return false }
        if group?.chips.contains(where: \.isFailed) == true { return true }
        let recovered = Set(group?.recoveredStepIds ?? [])
        return steps.contains { $0.kind == .tool && $0.phase == .failed && !recovered.contains($0.id) }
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
            collapsedRail(model)
        }
        .animation(
            MokunMotion.standard,
            value: expanded
        )
        .animation(
            (reduceMotion || !isLiveTrailingGroup) ? nil : MokunMotion.quick,
            value: TurnRailKey(
                count: model.rail.beats.count, last: model.rail.beats.last?.id, extra: model.rail.foldedSteps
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

    private func beats(_ model: Derived) -> some View {
        TurnBeatList(
            rail: model.rail,
            isLiveTrailingGroup: isLiveTrailingGroup,
            revealedAll: revealedAll,
            revealAll: revealAllRows,
            bodiesDeferred: bodiesDeferred,
            onNeedHeavyBodies: onNeedHeavyBodies
        )
        .environment(\.railBodies, bodies)
    }

    @ViewBuilder
    private func collapsedRail(_ model: Derived) -> some View {
        // One header view for every state (shut or open, live or not): a tap always animates its
        // chevron. A shut live group ticks its clock once a second.
        let hasFoldedRows = model.rail.foldedSteps > 0 && !revealedAll
        let live = isLiveTrailingGroup && !expanded
        TimelineView(TurnHeaderClock(ticking: live)) { context in
            header(
                model.headerSourceSteps,
                liveLine: live ? TurnHeaderLine.live(steps: steps, now: max(context.date, .now - 1)) : nil,
                hasFoldedRows: hasFoldedRows
            )
        }

        // A finished, folded group keeps its last page preview under the header; opened, it is in its beat.
        if !expanded, !isLiveTrailingGroup,
           let card = steps.last(where: { $0.browser?.card?.drawsAsCard == true })?.browser?.card {
            BrowserStepCardView(card: card)
        }

        let chipsLine = expanded ? (group?.header(runningThoughtLabel: nil, expanded: true, hasFoldedRows: hasFoldedRows).chipsLine ?? []) : []
        if expanded, !(model.rail.beats.isEmpty && chipsLine.isEmpty) {
            openBeats(model, chipsLine: chipsLine)
                .transition(RailReveal())
        }
    }

    /// The beats of an open group start where the header's glyph column starts, right of a hairline that runs
    /// down from under the header glyph's centre; each beat's dot sits on it.
    private func openBeats(_ model: Derived, chipsLine: [TurnGroup.HeaderPart]) -> some View {
        VStack(alignment: .leading, spacing: TurnActivityMetrics.rowSpacing) {
            if !chipsLine.isEmpty {
                ExploreCollapseSummaryText(parts: chipsLine, fontSize: fontSize, style: .chips)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.leading, TurnActivityMetrics.railIndent + TurnActivityMetrics.gutterWidth)
                    .contentTransition(.numericText())
                    .animation(MokunMotion.quick, value: chipsLine.map(\.text))
            }
            beats(model)
        }
        .background(alignment: .leading) {
            Rectangle()
                .fill(MokunTheme.borderSoft)
                .frame(width: 1)
                .padding(.leading, TurnActivityMetrics.hairlineInset)
                .accessibilityHidden(true)
        }
    }

    /// The group's header line — the single place a group prints what it did or does.
    @ViewBuilder
    private func header(_ headerSourceSteps: [TurnStepSnapshot], liveLine: String?, hasFoldedRows: Bool) -> some View {
        let shipped = group?.header(runningThoughtLabel: nil, expanded: expanded, hasFoldedRows: hasFoldedRows)
            ?? RailHeader(
                title: [], trailing: nil, chipsLine: [],
                showsDiff: RailHeader.showsDiff(expanded: expanded, hasFoldedRows: hasFoldedRows)
            )
        let ownName = group?.namesItsWork == true ? nil : TurnHeaderLine.settled(steps: steps)
        let parts = ownName.map { [TurnGroup.HeaderPart(text: $0.text)] }
            ?? (shipped.title.isEmpty ? [TurnGroup.HeaderPart(text: String(localized: "\(steps.count) steps"))] : shipped.title)
        // The live line carries the clock and a thinking group's label is its time: neither says it twice.
        let trailing = liveLine != nil || ownName?.isThinking == true ? nil : shipped.trailing
        Button(action: headerClicked) {
            TurnAlignedRow(disclosure: TurnDisclosure(expanded: expanded, hovered: headerHovered)) {
                // What is running names the glyph too; a group of one thought has only the brain.
                headerGlyph(liveLine != nil || headerSourceSteps.isEmpty ? steps : headerSourceSteps)
            } content: {
                // One line: the summary truncates; the cluster (diff, trailing text) never wraps.
                HStack(alignment: .center, spacing: 8) {
                    if let liveLine {
                        ActivityShimmeringText(
                            text: liveLine, font: MokunType.chatUi(fontSize, weight: .medium),
                            active: !reduceMotion, truncates: true
                        )
                        .lineLimit(1)
                    } else {
                        ExploreCollapseSummaryText(parts: parts, fontSize: fontSize, style: .title)
                            .contentTransition(.opacity)
                            .animation(MokunMotion.quick, value: parts.map(\.text).joined(separator: "|"))
                    }
                    Spacer(minLength: 0)
                    headerCluster(headerSourceSteps, trailing: trailing, showsDiff: shipped.showsDiff)
                }
                .accessibilityHidden(true)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .turnRowHover()
        .onHover { headerHovered = $0 }
        .contextMenu { Button("Expand all") { setEverything(open: true) } }
        .accessibilityAction(named: Text("Expand all")) { setEverything(open: true) }
        .accessibilityLabel(((liveLine.map { [$0] } ?? parts.map(\.text)) + [trailing].compactMap { $0 }).joined(separator: ", "))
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
