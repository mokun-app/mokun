import SwiftUI

/// The runs of one automation as one row of the Chat sidebar: the bolt, "<automation> · N runs" and the status
/// of the run that most needs the person. Clicking unfolds the runs in place and again folds them.
struct ChatAutomationFoldRow: View {
    let runs: AutomationRuns
    let isOpen: Bool
    /// The open chat is one of the runs: the fold stays open and does not respond.
    let isPinnedOpen: Bool
    /// The most urgent run's mark (`AutomationRuns.mark`), from the runtime's `sessionActivity` — rendered, never re-derived.
    let mark: AutomationFoldMark
    let onToggle: () -> Void

    @Environment(\.sidebarRowLead) private var lead
    @State private var isHovered = false

    private var title: String { String(localized: "\(runs.name) · \(runs.count) runs") }

    var body: some View {
        Button(action: { if !isPinnedOpen { onToggle() } }) { line }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(title)
            .accessibilityValue(mark.status.accessibilityValue)
            .accessibilityHint(isOpen ? String(localized: "Fold the runs") : String(localized: "Show the runs"))
            .accessibilityAddTraits(.isButton)
            .background(SidebarRowBackground(
                cornerRadius: SessionListMetrics.rowCornerRadius,
                isSelected: false,
                hoverFill: isHovered ? MokunTheme.panelBackground.opacity(MokunOpacity.strong) : .clear
            ))
            .onHover { hovering in withAnimation(MokunMotion.quick) { isHovered = hovering } }
    }

    private var line: some View {
        HStack(spacing: 6) {
            Image(systemName: "bolt.fill")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                .accessibilityHidden(true)
            Text(verbatim: title)
                .font(MokunType.chrome(MokunType.body))
                .lineLimit(1)
                .foregroundStyle(MokunTheme.inkSecondary)
                .layoutPriority(1)
            Spacer(minLength: 8)
            SessionRowStatusMark(status: mark.status, isDone: mark.isDone)
            Image(systemName: "chevron.right")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .rotationEffect(.degrees(isOpen ? 90 : 0))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .padding(.leading, lead)
        .padding(.trailing, SidebarMetrics.navRowPadding)
        .frame(height: SessionListMetrics.rowHeight)
        .contentShape(Rectangle())
    }
}
