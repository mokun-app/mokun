import SwiftUI

/// An empty or failed screen: a glyph, a title, a message and optional actions on one card.
/// Mirrors the Mac notice card (panel fill, soft border, `emptyCard` radius), centred in its screen.
struct CompanionEmptyState<Actions: View>: View {
    let title: Text
    let systemImage: String
    var message: Text?
    @ViewBuilder var actions: () -> Actions

    @ScaledMetric(relativeTo: .body) private var glyphSide: CGFloat = 44

    var body: some View {
        VStack(spacing: CompanionSpace.s12) {
            CompanionSymbolImage(name: systemImage, size: CompanionIconSize.empty)
                .foregroundStyle(CompanionTheme.inkSecondary)
                .frame(width: glyphSide, height: glyphSide)
                .background(Circle().fill(CompanionTheme.chromeFill))
                .accessibilityHidden(true)
            title
                .companionFont(CompanionTheme.prose(CompanionType.heading, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .multilineTextAlignment(.center)
            if let message {
                message
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .multilineTextAlignment(.center)
            }
            actions()
        }
        .padding(CompanionSpace.s24)
        .frame(maxWidth: .infinity)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.emptyCard, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.emptyCard, style: .continuous)
                        .stroke(CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        .padding(.horizontal, CompanionSpace.s20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
    }
}

extension CompanionEmptyState where Actions == EmptyView {
    init(title: Text, systemImage: String, message: Text? = nil) {
        self.init(title: title, systemImage: systemImage, message: message) { EmptyView() }
    }
}

/// The filled accent button: accent fill, on-accent label, `control` radius.
struct CompanionProminentButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
            .foregroundStyle(CompanionTheme.onAccent)
            .padding(.horizontal, CompanionSpace.s14)
            .padding(.vertical, CompanionSpace.s8)
            .background(
                CompanionAccentFill(
                    shape: RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous),
                    isPressed: configuration.isPressed
                )
            )
            .opacity(isEnabled ? 1 : CompanionOpacity.dimmed)
    }
}

extension ButtonStyle where Self == CompanionProminentButtonStyle {
    static var companionProminent: CompanionProminentButtonStyle { CompanionProminentButtonStyle() }
}
