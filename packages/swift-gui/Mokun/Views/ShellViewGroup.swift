import SwiftUI

extension ShellTitlebarMetrics {
    /// The view group's hairline capsule and its segments (a 1 pt ring around 22 pt segments).
    static let viewGroupHeight: CGFloat = 24
    static let viewSegmentWidth: CGFloat = 26
    static let viewIconSize: CGFloat = 14
}

/// The titlebar's quiet group of panel toggles (browser, terminal, inspector). One hairline capsule;
/// a segment whose panel is open carries the selected fill, the others stay muted.
struct ShellViewGroup<Segments: View>: View {
    @ViewBuilder let segments: Segments

    var body: some View {
        HStack(spacing: 0) { segments }
            .padding(1)
            .frame(height: ShellTitlebarMetrics.viewGroupHeight)
            .background(Capsule().stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
    }
}

/// One toggle of the view group. `showsDot` marks something waiting in a closed panel.
struct ShellViewSegment: View {
    let systemImage: String
    let help: String
    var isSelected = false
    var showsDot = false
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: systemImage, pointSize: ShellTitlebarMetrics.viewIconSize, weight: .medium)
                .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkMuted)
                .frame(
                    width: ShellTitlebarMetrics.viewSegmentWidth,
                    height: ShellTitlebarMetrics.viewGroupHeight - 2
                )
                .background(Capsule().fill(fill))
                .overlay(alignment: .topTrailing) {
                    if showsDot {
                        Circle()
                            .fill(MokunTheme.accentFill)
                            .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
                            .offset(x: -3, y: 3)
                            .accessibilityHidden(true)
                    }
                }
                .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .focusEffectDisabled()
        .onHover { isHovered = $0 }
        .accessibilityLabel(help)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
        .help(help)
    }

    private var fill: Color {
        if isSelected { return MokunTheme.panelMuted }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear
    }
}
