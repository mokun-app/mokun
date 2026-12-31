import SwiftUI

/// Menu row for themed popovers (composer "+", sidebar Customize): a muted
/// icon tile, title, optional subtitle, count badge and drill-in chevron.
/// Only the active row takes the accent.
struct ComposerMenuRow: View {
    let icon: String
    let title: String
    var titleLines = 1
    var subtitle: String? = nil
    var subtitleLines = 2
    var badge: String? = nil
    var isActive = false
    var showsChevron = false
    var isDestructive = false
    let action: () -> Void

    @State private var isHovering = false

    var body: some View {
        Button(action: action) {
            HStack(spacing: 10) {
                MokunSymbolImage(name: icon, pointSize: MokunIconSize.inline, weight: .semibold)
                    .foregroundStyle(isDestructive ? MokunTheme.danger : isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
                    .frame(width: MokunControlSize.regularIcon, height: MokunControlSize.regularIcon)
                    .background(
                        RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                            .fill(isActive ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid))
                    )
                VStack(alignment: .leading, spacing: 1) {
                    Text(title)
                        .font(MokunTheme.chromeFont(MokunType.body, weight: isActive ? .semibold : .medium))
                        .foregroundStyle(isDestructive ? MokunTheme.danger : MokunTheme.ink)
                        .lineLimit(titleLines)
                    if let subtitle, !subtitle.isEmpty {
                        Text(subtitle)
                            .font(MokunTheme.chromeFont(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .multilineTextAlignment(.leading)
                            .lineLimit(subtitleLines)
                    }
                }
                Spacer(minLength: 6)
                if let badge {
                    Text(badge)
                        .font(MokunType.chrome(MokunType.badge, weight: .bold))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .padding(.horizontal, 6)
                        .frame(height: 18)
                        .background(Capsule().fill(MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid)))
                }
                if isActive {
                    Image(systemName: "checkmark")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .bold))
                        .foregroundStyle(MokunTheme.accent)
                        .accessibilityHidden(true)
                } else if showsChevron {
                    Image(systemName: "chevron.right")
                        .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 6)
            .padding(.horizontal, 6)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                    .fill(isHovering || isActive ? MokunTheme.accent.opacity(MokunOpacity.hoverFill) : Color.clear)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .accessibilityLabel(subtitle.map { "\(title), \($0)" } ?? title)
        .accessibilityAddTraits(isActive ? .isSelected : [])
    }
}
