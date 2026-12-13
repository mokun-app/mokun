import SwiftUI

/// The inspector header: the open slot's name as the title, the slot buttons on the right. No frame and no
/// backing behind the buttons; a single slot is just the title.
struct InspectorHeader: View {
    let slots: [InspectorSlot]
    let selected: InspectorTab
    let showsUnreadDot: Bool
    let onSelect: (InspectorTab) -> Void

    var body: some View {
        HStack(spacing: 8) {
            Text(selected.title)
                .mokunTier(.title)
                .lineLimit(1)
                .truncationMode(.tail)
                .frame(maxWidth: .infinity, alignment: .leading)
            if slots.count > 1 {
                HStack(spacing: RightInspectorMetrics.slotButtonGap) {
                    ForEach(slots) { slot in
                        InspectorSlotButton(
                            slot: slot,
                            isSelected: slot.tab == selected,
                            showsUnreadDot: slot.tab == .overview && showsUnreadDot
                        ) { onSelect(slot.tab) }
                    }
                }
            }
        }
        .padding(.horizontal, RightInspectorMetrics.headerInset)
        .frame(height: RightInspectorMetrics.headerHeight)
        .animation(MokunMotion.quick, value: selected)
    }
}

/// One inspector slot as a quiet icon button, in the header and on the rail. A slot without content is dimmed
/// and disabled; its tooltip says why. The running count and the unread signal sit at the bottom-right corner.
struct InspectorSlotButton: View {
    let slot: InspectorSlot
    let isSelected: Bool
    var showsUnreadDot = false
    let action: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: slot.tab.icon, pointSize: MokunIconSize.toolbar, weight: .medium, opticalScale: 1.05)
                .frame(width: RightInspectorMetrics.slotButtonSize, height: RightInspectorMetrics.slotButtonSize)
                .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkMuted)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                        .fill(fill)
                )
                .overlay(alignment: .bottomTrailing) { corner }
                .opacity(slot.isEnabled ? 1 : MokunOpacity.faint)
                .contentShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        }
        .buttonStyle(.plain)
        .focusable(false)
        .disabled(!slot.isEnabled)
        .onHover { isHovered = $0 && slot.isEnabled }
        .help(slot.disabledReason ?? slot.tab.title)
        .accessibilityLabel(slot.tab.title)
        .accessibilityValue(slot.badge > 0 ? String(localized: "\(slot.badge) running") : "")
        .accessibilityHint(slot.disabledReason ?? "")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var fill: Color {
        if isSelected { return MokunTheme.panelMuted }
        return isHovered ? MokunTheme.panelMuted.opacity(MokunOpacity.dimmed) : .clear
    }

    @ViewBuilder
    private var corner: some View {
        if slot.badge > 0 {
            Text("\(slot.badge)")
                .font(MokunType.glyph(RightInspectorMetrics.countSize, weight: .bold))
                .foregroundStyle(MokunTheme.accent)
                .monospacedDigit()
                .padding(.horizontal, 4)
                .frame(minWidth: RightInspectorMetrics.countBackingHeight, minHeight: RightInspectorMetrics.countBackingHeight)
                .background(
                    RoundedRectangle(cornerRadius: RightInspectorMetrics.countBackingRadius, style: .continuous)
                        .fill(MokunTheme.panelBackground)
                )
                .offset(x: 2, y: 2)
                .accessibilityHidden(true)
        } else if showsUnreadDot, !isSelected {
            Circle()
                .fill(MokunTheme.accent)
                .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
                .padding(.trailing, 4)
                .padding(.bottom, 4)
                .accessibilityHidden(true)
        }
    }
}

/// The inspector when there is no room for its column: the same five slots as
/// a 48 pt rail. A slot opens its panel as a popover anchored to the rail.
struct InspectorRail: View {
    let slots: [InspectorSlot]
    let selected: InspectorTab
    let isPopoverPresented: Bool
    let onSelect: (InspectorTab) -> Void

    var body: some View {
        VStack(spacing: RightInspectorMetrics.slotButtonGap) {
            ForEach(slots) { slot in
                InspectorSlotButton(
                    slot: slot,
                    isSelected: isPopoverPresented && selected == slot.tab
                ) { onSelect(slot.tab) }
            }
        }
        .padding(.vertical, 6)
        .padding(.top, RightInspectorMetrics.cardContentTopInset)
        .frame(width: RightInspectorMetrics.railWidth - ShellCardMetrics.inset, alignment: .top)
        .frame(maxHeight: .infinity, alignment: .top)
        .padding(.top, ShellCardMetrics.top)
        .padding(.trailing, ShellCardMetrics.inset)
        .padding(.bottom, ShellCardMetrics.inset)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(String(localized: "Inspector", comment: "Accessibility label of the collapsed inspector rail"))
    }
}
