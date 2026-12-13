// App/MokunChip.swift
// The one chip: a small bordered pill that names a thing or a state. Size
// (compact 24 pt, regular 28 pt), tone, an optional leading glyph, an optional
// remove button and a selected state; the content decides the rest. Tauri twin
// `Chip` (ui/primitives/Chip.tsx), spec in `MokunChipSpec`.

import SwiftUI

enum MokunChipTone { case neutral, accent, success, warning, danger }
enum MokunChipSize { case compact, regular }

struct MokunChip<Content: View>: View {
    var tone: MokunChipTone = .neutral
    var size: MokunChipSize = .regular
    var systemImage: String? = nil
    var isSelected = false
    /// Adds a trailing × button; nil leaves the chip without one.
    var onRemove: (() -> Void)? = nil
    var removeLabel: LocalizedStringKey = "Remove"
    @ViewBuilder var content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
        HStack(spacing: MokunChipSpec.gap) {
            if let systemImage {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .medium)
                    .accessibilityHidden(true)
            }
            content()
            if let onRemove {
                Button(action: onRemove) {
                    Image(systemName: "xmark")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help(removeLabel)
                .accessibilityLabel(removeLabel)
            }
        }
        .font(MokunType.chrome(size == .regular ? MokunType.caption : MokunType.badge, weight: .medium))
        .foregroundStyle(foreground)
        .padding(.horizontal, size == .regular ? MokunChipSpec.paddingRegular : MokunChipSpec.paddingCompact)
        .frame(height: size == .regular ? MokunControlSize.compactIcon : MokunControlSize.miniIcon)
        .background(shape.fill(fill))
        .overlay(shape.stroke(stroke, lineWidth: 1))
        .contentShape(shape)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var color: Color? {
        switch tone {
        case .neutral: return nil
        case .accent: return MokunTheme.accent
        case .success: return MokunTheme.success
        case .warning: return MokunTheme.warning
        case .danger: return MokunTheme.danger
        }
    }

    private var foreground: Color { color ?? (isSelected ? MokunTheme.ink : MokunTheme.inkSecondary) }

    private var fill: Color {
        if let color { return color.opacity(MokunOpacity.tint) }
        return isSelected ? MokunTheme.sidebarSelectedFill : MokunTheme.panelMuted
    }

    private var stroke: Color {
        if let color { return color.opacity(MokunOpacity.faint) }
        return isSelected ? MokunTheme.border : MokunTheme.borderSoft
    }
}
