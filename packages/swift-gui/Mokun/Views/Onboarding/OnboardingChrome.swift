// Views/Onboarding/OnboardingChrome.swift
// Pieces every onboarding step shares: the step heading, the step indicator,
// the panel look, and the small buttons and tiles of the rows.

import SwiftUI

enum OnboardingMetrics {
    /// Width of a step's content column; the canvas sets it at ~920.
    static let columnWidth = MokunTheme.contentColumnWidth
    static let sideInset: CGFloat = 32
    static let tileSize: CGFloat = 36
}

struct OnboardingStepHeader: View {
    let title: String
    let subtitle: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .mokunText(.displayTitle)
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text(subtitle)
                .font(MokunType.chrome(MokunType.sectionTitle))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One dot per step: the current one a longer pill, earlier ones in
/// accent, later ones muted.
struct OnboardingStepIndicator: View {
    let step: OnboardingStep

    var body: some View {
        HStack(spacing: 6) {
            ForEach(OnboardingStep.allCases) { item in
                Capsule()
                    .fill(item.rawValue <= step.rawValue ? MokunTheme.accent : MokunTheme.border)
                    .frame(width: item == step ? 24 : 6, height: 6)
            }
        }
        .animation(MokunMotion.standard, value: step)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            String(localized: "Step \(step.rawValue + 1) of \(OnboardingStep.allCases.count)", comment: "Onboarding progress for VoiceOver")
        )
    }
}

extension View {
    /// Raised container of a row group: panel fill, soft border, card radius.
    func onboardingPanel(highlighted: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return background(shape.fill(MokunTheme.panelBackground))
            .overlay(shape.strokeBorder(highlighted ? MokunTheme.accentFill : MokunTheme.borderSoft, lineWidth: highlighted ? 1.5 : 1))
    }
}

/// The square logo slot at the head of a provider, server or connector row.
struct OnboardingLogoTile<Content: View>: View {
    var isHighlighted = false
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .frame(width: OnboardingMetrics.tileSize, height: OnboardingMetrics.tileSize)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                    .fill(isHighlighted ? MokunTheme.accent.opacity(MokunOpacity.tint) : MokunTheme.panelMuted)
            )
    }
}

/// "Connected" / "Found" status chip.
struct OnboardingStatusChip: View {
    let text: String
    var tint: Color = MokunTheme.success
    var kind: MokunStatusKind = .done

    var body: some View {
        HStack(spacing: 6) {
            MokunStatusDot(kind: kind, tint: tint)
            Text(text)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(tint)
        }
        .accessibilityElement(children: .combine)
    }
}

/// A row's compact action: `MokunSecondaryButtonStyle` at the row's height.
struct OnboardingRowButton: View {
    let title: String
    var isBusy = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isBusy {
                MokunSpinner()
            } else {
                Text(title)
            }
        }
        .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
        .disabled(isBusy)
    }
}

/// Footnote with a leading glyph ("Keys are stored in the macOS Keychain …").
struct OnboardingFootnote: View {
    let systemImage: String
    let text: String

    var body: some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .medium)
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(MokunTheme.inkMuted)
        .accessibilityElement(children: .combine)
    }
}

/// Shown in steps 2 to 5 while the runtime they write to is not there.
struct OnboardingRuntimeNotice: View {
    let link: OnboardingViewModel.Link
    let retry: () -> Void

    var body: some View {
        if link != .ready {
            HStack(spacing: 10) {
                if link == .connecting {
                    MokunSpinner()
                    Text("Mokun is starting up — this takes a moment.")
                } else {
                    MokunSymbolImage(name: "exclamationmark.triangle.fill", pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.warning)
                    Text("Mokun could not start. You can set this up later in Settings.")
                    Spacer(minLength: 8)
                    Button("Try again", action: retry)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.panelMuted)
            )
        }
    }
}
