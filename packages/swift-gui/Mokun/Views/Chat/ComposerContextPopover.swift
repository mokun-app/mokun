// Chat/ComposerContextPopover.swift
// What the composer's context ring opens, in Chat, Code and Design alike: the
// context window with what fills it, and the provider's token and cost report when
// the runtime has one. Nothing else about the session lives here.

import MokunGUIKit
import SwiftUI

struct ComposerContextPopover: View {
    let status: ComposerStatus

    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.dismiss) private var dismiss

    private var state: AgentState? { apiService.currentState }

    private var level: ContextUsagePresentation.Level { ContextUsagePresentation.Level(wire: status.contextUsageLevel) }
    private var windowAssumed: Bool {
        status.maxContextTokens > 0 && ContextUsagePresentation.isWindowAssumed(status.contextWindowSource)
    }
    private var ratio: Double {
        status.maxContextTokens > 0 ? min(1, Double(status.contextTokens) / Double(status.maxContextTokens)) : 0
    }

    private var breakdown: ContextBreakdownPresentation? {
        state?.contextBreakdown.flatMap {
            ContextBreakdownPresentation($0, contextTokens: status.contextTokens, windowTokens: status.maxContextTokens)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: MokunPanelListMetrics.sectionPadding / 2) {
            MokunPanelStack {
                MokunPanelSection {
                    contextHeader
                    bigNumber
                    bar
                    if let breakdown {
                        compactRow(breakdown)
                        ComposerContextBreakdownList(presentation: breakdown)
                    }
                }
                if !usagePresentation.rows.isEmpty {
                    MokunPanelSection {
                        MokunSectionHeader(title: String(localized: "Usage"))
                        usageGrid(usagePresentation)
                    }
                }
            }
            if breakdown != nil {
                Text("Parts are estimated.")
                    .font(MokunType.chrome(MokunType.sectionLabel))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(14)
        .frame(width: Self.width)
    }

    static let width: CGFloat = 368

    // MARK: - Context

    private var headerTint: Color {
        level == .critical ? MokunTheme.danger : windowAssumed ? MokunTheme.warning : MokunTheme.inkSecondary
    }

    private var contextHeader: some View {
        MokunSectionHeader(title: String(localized: "Context")) {
            if status.maxContextTokens > 0 {
                Text("\(Int((ratio * 100).rounded()))% used")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .monospacedDigit()
                    .foregroundStyle(headerTint)
            }
        }
    }

    private var windowText: String {
        let line = String(localized: "/ \(Self.compactNumber(status.maxContextTokens)) tokens")
        return windowAssumed ? String(localized: "\(line) (assumed)") : line
    }

    @ViewBuilder
    private var bigNumber: some View {
        if status.maxContextTokens > 0 {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(Self.compactNumber(status.contextTokens))
                    .font(MokunType.chrome(MokunType.headline, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.ink)
                Text(windowText)
                    .font(MokunType.chrome(MokunType.label))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .help(windowAssumed ? ContextUsagePresentation.assumedWindowNote : "")
        } else {
            Text("Idle")
                .font(MokunType.chrome(MokunType.label, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    private var bar: some View {
        let segments: [ComposerContextBar.Segment] = breakdown.map { presentation in
            presentation.rows.map { .init(share: $0.windowShare, color: $0.tint.color) }
        } ?? [.init(share: ratio, color: level == .critical ? MokunTheme.danger : windowAssumed ? MokunTheme.warning : MokunTheme.accent)]
        return ComposerContextBar(segments: segments, compactShare: breakdown?.compactShare)
    }

    private func compactRow(_ breakdown: ContextBreakdownPresentation) -> some View {
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Compacts at \(Self.compactNumber(breakdown.compactAtTokens))")
                Text("\(Self.compactNumber(breakdown.leftUntilCompaction)) left")
            }
            .font(MokunType.chrome(MokunType.sectionLabel))
            .foregroundStyle(MokunTheme.inkMuted)
            Spacer(minLength: 0)
            compactButton
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder
    private var compactButton: some View {
        let label = Label(
            state?.generating == true ? String(localized: "Compact after this run") : String(localized: "Compact now"),
            systemImage: "arrow.down.right.and.arrow.up.left"
        )
        if level == .critical {
            Button(action: compact) { label }.buttonStyle(MokunPrimaryButtonStyle(size: .compact))
        } else {
            Button(action: compact) { label }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
    }

    /// The palette's `/compact`: same text and hint the composer sends, so the runtime resolves it as the
    /// harness control (queued until the run ends when one is in progress).
    private func compact() {
        let api = apiService
        let hint = ComposerSlashCommand.leadingCommand(in: "/compact")?.hint
        dismiss()
        Task { _ = try? await api.sendMessage("/compact", commandHint: hint) }
    }

    private var usagePresentation: UsageRowsPresentation {
        UsageRowsPresentation(cacheHitRatio: state?.cacheHitRatio, taskBudget: state?.taskBudget, ledger: state?.usageLedger)
    }

    /// One grid so the token and cost columns share their edges across rows.
    private func usageGrid(_ presentation: UsageRowsPresentation) -> some View {
        Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 4) {
            ForEach(presentation.rows) { row in
                GridRow(alignment: .firstTextBaseline) {
                    Text(row.label)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .gridColumnAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    usageCell(row.tokens)
                    usageCell(row.cost)
                        .frame(minWidth: Self.costColumnMinWidth, alignment: .trailing)
                }
            }
        }
    }

    @ViewBuilder
    private func usageCell(_ cell: UsageRowsPresentation.Cell?) -> some View {
        if let cell {
            Text(cell.text)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(cell.muted ? MokunTheme.inkMuted : MokunTheme.ink)
                .lineLimit(1)
                .fixedSize()
                .gridColumnAlignment(.trailing)
                .help(cell.help ?? "")
        } else {
            Color.clear.frame(width: 0, height: 0)
        }
    }

    /// Minimum width of the cost column, so amounts of different rows end on one edge.
    private static let costColumnMinWidth: CGFloat = 64

    /// The app's display language without the system region: an English UI on a German-region Mac still reads "8.19K".
    nonisolated static func displayLocale() -> Locale { Locale(identifier: UiLocaleHeader.value()) }

    /// Compact count in the app's language; ICU rounds into the next unit, so
    /// thousands never print as "1000K".
    nonisolated static func compactNumber(_ n: Int, locale: Locale = displayLocale()) -> String {
        guard n >= 1_000 else { return n.formatted(.number.locale(locale)) }
        return n.formatted(.number.notation(.compactName).precision(.significantDigits(1...3)).locale(locale))
    }
}
