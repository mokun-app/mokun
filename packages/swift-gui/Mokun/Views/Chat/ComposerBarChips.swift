// Chat/ComposerBarChips.swift
// The two fixed-place controls of the composer bar that carry state: the
// approval-mode chip (left) and the context ring (right). Both keep their
// place at every width; a narrower card only drops their labels.

import MokunGUIKit
import SwiftUI

/// Approval mode as a chip tinted by risk: Full auto reads as caution, Plan as
/// the accent, the rest neutral. Icon-only when the card is narrow; the tint stays.
struct ComposerApprovalChip: View {
    let mode: ApprovalMode
    let showsLabel: Bool
    let onSelect: (ApprovalMode) -> Void

    @State private var isOpen = false

    private var tint: Color? {
        switch mode {
        case .fullAuto: return MokunTheme.warning
        case .plan: return MokunTheme.accent
        case .ask, .acceptEdits: return nil
        }
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        Button { isOpen.toggle() } label: {
            HStack(spacing: 6) {
                Image(systemName: mode.systemImage)
                    .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                    .accessibilityHidden(true)
                if showsLabel {
                    Text(mode.title)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .lineLimit(1)
                }
                if showsLabel {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
            }
            .foregroundStyle(tint ?? MokunTheme.inkSecondary)
            .padding(.horizontal, 8)
            .frame(height: MokunControlSize.regularIcon)
            .background(shape.fill(tint.map { $0.opacity(MokunOpacity.tint) } ?? .clear))
            .overlay(shape.stroke(tint.map { $0.opacity(MokunOpacity.faint) } ?? MokunTheme.borderSoft, lineWidth: 1))
            .modifier(ComposerToolbarHoverFill(cornerRadius: MokunRadius.control, isActive: isOpen || tint != nil))
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
        .help("Approval mode: \(mode.title) — \(mode.subtitle)")
        .accessibilityLabel("Approval mode: \(mode.title)")
        .popover(isPresented: $isOpen, arrowEdge: .top) {
            ComposerPopoverScaffold(
                title: String(localized: "How much the agent may do in this chat without asking.")
            ) {
                ComposerApprovalModePopover(selected: mode) { picked in
                    isOpen = false
                    onSelect(picked)
                }
            }
        }
    }
}

/// Context ring: a button that opens `ComposerContextPopover` anchored to it. The percentage is in the
/// tooltip and the accessibility value; a plain gauge stands in while token counts are hidden.
struct ComposerContextRing: View {
    let status: ComposerStatus
    let showsTokenCounts: Bool

    @State private var isFactsOpen = false
    /// False for the invisible copies the bar is measured with (`ComposerTierMeter`): only the one on screen opens.
    @Environment(\.isEnabled) private var isEnabled
    @Environment(MokunAppState.self) private var appState

    private var ratio: Double {
        status.maxContextTokens > 0 ? Double(status.contextTokens) / Double(status.maxContextTokens) : 0
    }

    private var isCritical: Bool { ContextUsagePresentation.Level(wire: status.contextUsageLevel) == .critical }
    private var windowAssumed: Bool { ContextUsagePresentation.isWindowAssumed(status.contextWindowSource) }
    private var percent: Int { Int((min(max(ratio, 0), 1) * 100).rounded()) }

    private var ringColor: Color {
        isCritical ? MokunTheme.danger : windowAssumed ? MokunTheme.warning : MokunTheme.inkMuted
    }

    var body: some View {
        Button { isFactsOpen.toggle() } label: {
            glyph
                .padding(.horizontal, 6)
                .frame(minWidth: MokunControlSize.regularIcon, minHeight: MokunControlSize.regularIcon)
                .modifier(ComposerToolbarHoverFill(cornerRadius: MokunRadius.control, isActive: false))
                .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
        .help(help)
        .accessibilityLabel("Context")
        .accessibilityValue(showsTokenCounts ? "\(percent)%" : "")
        .popover(isPresented: $isFactsOpen, arrowEdge: .top) {
            ComposerContextPopover(status: status)
        }
        .onChange(of: appState.composerPanels.context) { _, _ in if isEnabled { isFactsOpen = true } }
    }

    @ViewBuilder
    private var glyph: some View {
        if showsTokenCounts {
            ZStack {
                Circle().stroke(ringColor.opacity(MokunOpacity.tintStrong), lineWidth: 3.6)
                Circle()
                    .trim(from: 0, to: min(max(ratio, 0), 1))
                    .stroke(ringColor.opacity(MokunOpacity.nearSolid), style: StrokeStyle(lineWidth: 3.6, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
            .frame(width: 17, height: 17)
        } else {
            Image(systemName: "gauge.with.dots.needle.50percent")
                .font(MokunType.glyph(MokunIconSize.toolbar, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityHidden(true)
        }
    }

    private var help: String {
        guard showsTokenCounts else { return String(localized: "Context") }
        let base = String(localized: "Session · context \(status.contextTokens) / \(status.maxContextTokens) tokens (\(percent)%)")
        return windowAssumed ? base + " — \(ContextUsagePresentation.assumedWindowNote)" : base
    }
}
