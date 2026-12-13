import SwiftUI

/// An automation's runs as one row of a project home's chat list: the bolt, "<automation> · N runs", the date of
/// the newest run and the mark of the run that most needs the person. Clicking unfolds the runs in place.
struct ProjectHomeRunsRow: View {
    let runs: AutomationRuns
    let isOpen: Bool
    /// The open chat is one of the runs: the fold stays open and does not respond.
    let isPinnedOpen: Bool
    let mark: AutomationFoldMark
    let onToggle: () -> Void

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
        HStack(spacing: 10) {
            Image(systemName: "bolt.fill")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                .accessibilityHidden(true)
            Text(verbatim: title)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .layoutPriority(1)
            Spacer(minLength: 8)
            Text(verbatim: ProjectHomeChatList.dateText(millis: runs.newest.updatedAt))
                .font(MokunType.chrome(MokunType.caption).monospacedDigit())
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
            SessionRowStatusMark(status: mark.status, isDone: mark.isDone)
            Image(systemName: "chevron.right")
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .rotationEffect(.degrees(isOpen ? 90 : 0))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(minHeight: SessionListMetrics.rowHeight)
        .contentShape(Rectangle())
    }
}
