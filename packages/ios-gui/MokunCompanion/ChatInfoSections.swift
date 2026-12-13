import MokunGUIKit
import SwiftUI

/// The running count at an icon's bottom-right corner, as the Mac's slot count: a small bold accent number
/// on a panel backing. Hidden at 0.
struct ChatInfoCountBadge: View {
    let count: Int

    /// The Mac's count backing height. @provenance design — the Mac `RightInspectorMetrics.countBackingHeight`.
    private static let backingHeight: CGFloat = 15

    var body: some View {
        if let text = ChatInfoFacts.badgeText(count) {
            Text(text)
                .companionFont(CompanionTheme.chrome(CompanionType.badge, weight: .bold))
                .foregroundStyle(CompanionTheme.inkSecondary)
                .monospacedDigit()
                .padding(.horizontal, CompanionSpace.s4)
                .frame(minWidth: Self.backingHeight, minHeight: Self.backingHeight)
                .background(
                    RoundedRectangle(cornerRadius: CompanionRadius.inlineCode, style: .continuous)
                        .fill(CompanionTheme.panelBackground)
                )
                .offset(x: CompanionSpace.s4, y: CompanionSpace.s4)
                .accessibilityHidden(true)
        }
    }
}

/// An uppercase section label, the settings-list header voice.
@MainActor func chatInfoSectionHeader(_ title: LocalizedStringKey) -> some View {
    Text(title)
        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel, weight: .semibold))
        .foregroundStyle(CompanionTheme.inkSecondary)
        .textCase(.uppercase)
        .kerning(0.8)
}
