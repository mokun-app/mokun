// Views/Onboarding/OnboardingChrome.swift
// Pieces every onboarding step shares: the step heading, the step indicator,
// the panel look, and the small buttons and tiles of the rows.

import SwiftUI

enum OnboardingMetrics {
    /// Width of a step's content column in sheets that host the same screens.
    static let columnWidth = MokunTheme.contentColumnWidth
    /// Side inset of the import screens inside the Settings sheet.
    static let sideInset: CGFloat = 32
    /// Side inset of a step in the fixed onboarding window.
    static let stepInset: CGFloat = 64
    static let tileSize: CGFloat = 36
    static let barHeight: CGFloat = 52
    static let footerHeight: CGFloat = 68
    /// Gap between a step's header and its blocks, and between the blocks.
    static let blockGap: CGFloat = 20
}

extension View {
    /// A step's content area between the title strip and the footer: top aligned, the design insets.
    func onboardingContentArea() -> some View {
        padding(.horizontal, OnboardingMetrics.stepInset)
            .padding(.top, 32)
            .padding(.bottom, 28)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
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

/// The seven step names in the title area: earlier ones with an accent check, the current one raised on a
/// panel pill, later ones muted. The window controls own the left end.
struct OnboardingStepStrip: View {
    let step: OnboardingStep

    var body: some View {
        HStack(spacing: 10) {
            ForEach(OnboardingStep.allCases) { item in
                if item != .welcome { separator }
                entry(item)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(height: OnboardingMetrics.barHeight)
        .background(MokunTheme.sidebarBackground)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(
            String(localized: "Step \(step.rawValue + 1) of \(OnboardingStep.allCases.count)", comment: "Onboarding progress for VoiceOver")
        )
    }

    private var separator: some View {
        Rectangle().fill(MokunTheme.border).frame(width: 14, height: 1).accessibilityHidden(true)
    }

    @ViewBuilder
    private func entry(_ item: OnboardingStep) -> some View {
        if item.rawValue < step.rawValue {
            HStack(spacing: 4) {
                MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.tiny, weight: .bold)
                    .foregroundStyle(MokunTheme.accent)
                Text(item.title)
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .font(MokunType.chrome(MokunType.caption))
        } else if item == step {
            let pill = RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
            Text(item.title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .padding(.horizontal, 10)
                .padding(.vertical, 4)
                .background(pill.fill(MokunTheme.panelBackground))
                .overlay(pill.strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
                .mokunElevation(.raised)
                .accessibilityAddTraits(.isSelected)
        } else {
            Text(item.title)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }
}

/// Back on the left, one short hint in the middle, the step's one button on the right.
struct OnboardingFooterBar<Trailing: View>: View {
    let hint: String?
    var hintHasLock = false
    let back: () -> Void
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 12) {
            Button("Back", action: back)
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            Spacer(minLength: 12)
            trailing()
        }
        .overlay {
            if let hint {
                HStack(spacing: 6) {
                    if hintHasLock {
                        MokunSymbolImage(name: "lock", pointSize: MokunIconSize.inline, weight: .medium)
                    }
                    Text(hint).font(MokunType.chrome(MokunType.caption))
                }
                .foregroundStyle(MokunTheme.inkMuted)
                .allowsHitTesting(false)
            }
        }
        .padding(.horizontal, 28)
        .frame(maxWidth: .infinity)
        .frame(height: OnboardingMetrics.footerHeight)
        .background(MokunTheme.sidebarBackground)
        .overlay(alignment: .top) { MokunDivider(strength: .section) }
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
    var size = OnboardingMetrics.tileSize
    @ViewBuilder let content: () -> Content

    var body: some View {
        content()
            .frame(width: size, height: size)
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

/// Footnote with a leading glyph ("Your chats, files and memory stay on this Mac.").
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
