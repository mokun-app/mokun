import SwiftUI

// MARK: - Button styles (primary / accent fill / secondary / icon)

/// Button labels stay on one line (both styles): a row too narrow for its
/// buttons must reflow the row, never break a label into a stack of words.
/// The sizes of a text button: one step of `MokunControlSize.scale` each, with the
/// side padding that goes with it. A call site names a step; it never passes a
/// number, so primary, secondary and danger buttons of one step are one size.
enum MokunButtonSize: CaseIterable {
    /// Dense chips and inline actions.
    case mini
    /// Actions inside cards, rows and banners.
    case compact
    case medium
    /// The one text-button height (what a style without a size takes).
    case regular
    case large
    /// The call to action of a welcome or ready screen.
    case hero

    var height: CGFloat {
        switch self {
        case .mini: MokunControlSize.miniIcon
        case .compact: MokunControlSize.compactIcon
        case .medium: MokunControlSize.regularIcon
        case .regular: MokunControlSize.secondaryButton
        case .large: MokunControlSize.primaryButton
        case .hero: MokunControlSize.heroButton
        }
    }

    var horizontalPadding: CGFloat {
        switch self {
        case .mini: 10
        case .compact, .medium: 12
        case .regular: 14
        case .large: 18
        case .hero: 28
        }
    }
}

/// Icon and title of a button on one center line: the icon sits in a fixed
/// square, so a font-based symbol's line box (ascent above, descent below) does
/// not pull it off the title's middle the way the automatic label style does.
struct MokunCenteredLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(alignment: .center, spacing: MokunButtonSpec.Text.gap) {
            configuration.icon
                .frame(width: MokunButtonSpec.Text.glyph, height: MokunButtonSpec.Text.glyph, alignment: .center)
            configuration.title
        }
    }
}

struct MokunPrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.mokunActionRow) private var isActionRow
    /// Nil: the height of the secondary button beside it (`mokunButtonHeight`).
    var size: MokunButtonSize? = nil
    /// Spans the width the parent offers (a card's one call to action) instead of hugging its label.
    var fillsWidth = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .labelStyle(MokunCenteredLabelStyle())
            .font(MokunType.chrome(MokunType.label, weight: .semibold))
            .foregroundStyle(MokunTheme.onAccent.opacity(isEnabled ? 1 : MokunButtonSpec.Primary.disabledLabel))
            .lineLimit(1)
            .fixedSize(horizontal: !fillsWidth, vertical: true)
            .padding(.horizontal, size?.horizontalPadding ?? 16)
            .frame(maxWidth: fillsWidth ? .infinity : nil, minHeight: size?.height ?? mokunButtonHeight(actionRow: isActionRow))
            .background(
                MokunAccentFill(
                    shape: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous),
                    isPressed: configuration.isPressed
                )
                .opacity(isEnabled ? 1 : MokunButtonSpec.Primary.disabledFill)
            )
            .overlay(MokunFocusRing(shape: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)))
            .focusEffectDisabled()
            .mokunPressScale(configuration.isPressed)
    }
}

/// The raised accent surface every filled accent control shares (primary
/// buttons, send, call-to-action chips): a top-to-bottom bevel of the logo
/// apricot, a light top edge, a fine accent rim and a soft drop shadow —
/// plastic like the rest of the chrome, not a flat slab. Pressing flattens it.
struct MokunAccentFill<S: InsettableShape>: View {
    let shape: S
    var isPressed = false

    var body: some View {
        shape
            .fill(
                LinearGradient(
                    colors: isPressed
                        ? [MokunTheme.accentFillBottom, MokunTheme.accentFill]
                        : [MokunTheme.accentFillTop, MokunTheme.accentFillBottom],
                    startPoint: .top,
                    endPoint: .bottom
                )
            )
            .overlay(
                shape.inset(by: 1).strokeBorder(
                    LinearGradient(
                        colors: [Color.white.opacity(isPressed ? MokunButtonSpec.Primary.glossPressed : MokunButtonSpec.Primary.gloss), Color.white.opacity(0)],
                        startPoint: .top,
                        endPoint: .center
                    ),
                    lineWidth: 1
                )
            )
            .overlay(shape.strokeBorder(MokunTheme.accent.opacity(MokunButtonSpec.Primary.rim), lineWidth: 1))
            .shadow(color: MokunTheme.shadowInk.opacity(isPressed ? MokunButtonSpec.Primary.shadowPressed : MokunButtonSpec.Primary.shadow), radius: isPressed ? 1 : 2, y: 1)
    }
}

extension EnvironmentValues {
    /// Set on a row of dialog actions (`mokunActionRow()`): its secondary
    /// buttons take the primary's height and padding, so Cancel and the
    /// confirming action read as one size.
    @Entry var mokunActionRow = false
}

extension View {
    func mokunActionRow() -> some View {
        environment(\.mokunActionRow, true)
    }
}

/// An explicit `size` wins over the action-row size.
/// The one height of text buttons: primary, secondary and danger buttons side by side are
/// the same size; a dialog's action row is one step larger for all of them.
func mokunButtonHeight(actionRow: Bool) -> CGFloat {
    actionRow ? MokunControlSize.primaryButton : MokunControlSize.secondaryButton
}

struct MokunSecondaryButtonStyle: ButtonStyle {
    @Environment(\.mokunActionRow) private var isActionRow
    @Environment(\.isEnabled) private var isEnabled
    var size: MokunButtonSize? = nil

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .labelStyle(MokunCenteredLabelStyle())
            .font(MokunType.chrome(MokunType.label, weight: .semibold))
            .foregroundStyle(MokunTheme.inkSecondary)
            .lineLimit(1)
            .fixedSize()
            .padding(.horizontal, size?.horizontalPadding ?? (isActionRow ? 16 : 12))
            .padding(.vertical, 6)
            .frame(minHeight: size?.height ?? mokunButtonHeight(actionRow: isActionRow))
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(MokunTheme.chromeRaised.opacity(configuration.isPressed ? MokunButtonSpec.Secondary.fillPressed : MokunButtonSpec.Secondary.fill))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunButtonSpec.Secondary.stroke), lineWidth: 1)
                    )
            )
            .overlay(MokunFocusRing(shape: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)))
            .focusEffectDisabled()
            // A disabled button must read as one (the primary style dims too).
            .opacity(isEnabled ? 1 : MokunButtonSpec.Secondary.disabled)
            .mokunPressScale(configuration.isPressed)
    }
}

/// The one icon-button look: borderless, ink glyph, a soft fill only on hover
/// or press (accent tint while `isActive`). `MokunToolbarButton` wraps it.
struct MokunIconButtonStyle: ButtonStyle {
    var size: CGFloat = MokunControlSize.toolbarButton
    var cornerRadius: CGFloat = MokunRadius.toolbarButton
    var isActive = false

    func makeBody(configuration: Configuration) -> some View {
        MokunIconButtonBody(
            label: configuration.label,
            isPressed: configuration.isPressed,
            size: size,
            cornerRadius: cornerRadius,
            isActive: isActive
        )
    }
}

private struct MokunIconButtonBody<Label: View>: View {
    let label: Label
    let isPressed: Bool
    let size: CGFloat
    let cornerRadius: CGFloat
    let isActive: Bool

    @Environment(\.isEnabled) private var isEnabled
    @State private var isHovered = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
        label
            .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
            .frame(width: size, height: size)
            .background(shape.fill(fill))
            .contentShape(shape)
            .opacity(isEnabled ? 1 : MokunButtonSpec.Toolbar.disabled)
            .overlay(MokunFocusRing(shape: shape))
            .onHover { isHovered = $0 && isEnabled }
            .animation(MokunMotion.quick, value: isHovered)
            .focusEffectDisabled()
            .mokunPressScale(isPressed)
    }

    private var fill: Color {
        if isActive { return MokunTheme.accent.opacity(isPressed ? MokunButtonSpec.Toolbar.activePressed : MokunButtonSpec.Toolbar.active) }
        if isPressed { return MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.pressed) }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunButtonSpec.Toolbar.hover) : .clear
    }
}

struct MokunDangerIconButtonStyle: ButtonStyle {
    var size: CGFloat = MokunButtonSpec.DangerIcon.size

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(MokunTheme.danger.opacity(configuration.isPressed ? MokunButtonSpec.DangerIcon.labelPressed : MokunButtonSpec.DangerIcon.label))
            .frame(width: size, height: size)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(MokunTheme.dangerSoft.opacity(configuration.isPressed ? MokunButtonSpec.DangerIcon.fillPressed : MokunButtonSpec.DangerIcon.fill))
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                            .stroke(MokunTheme.danger.opacity(MokunButtonSpec.DangerIcon.stroke), lineWidth: 1)
                    )
            )
            .overlay(MokunFocusRing(shape: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)))
            .focusEffectDisabled()
            .mokunPressScale(configuration.isPressed)
    }
}

/// A `.plain` button that is also a keyboard focus stop: its label is unchanged
/// and the focus ring (Full Keyboard Access only) hugs `cornerRadius`.
struct MokunFocusablePlainButtonStyle: ButtonStyle {
    var cornerRadius: CGFloat = MokunRadius.control

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .overlay(MokunFocusRing(shape: RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)))
            .opacity(configuration.isPressed ? MokunOpacity.strong : 1)
            .focusEffectDisabled()
            .mokunPressScale(configuration.isPressed)
    }
}

extension ButtonStyle where Self == MokunFocusablePlainButtonStyle {
    /// `.plain` plus a keyboard stop with the app's focus ring.
    static var mokunFocusablePlain: MokunFocusablePlainButtonStyle { MokunFocusablePlainButtonStyle() }
    static func mokunFocusablePlain(cornerRadius: CGFloat) -> MokunFocusablePlainButtonStyle {
        MokunFocusablePlainButtonStyle(cornerRadius: cornerRadius)
    }
}
