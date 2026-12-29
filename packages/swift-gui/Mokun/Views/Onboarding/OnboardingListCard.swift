// Views/Onboarding/OnboardingListCard.swift
// A titled card of rows in the model step: rows with hairlines between them, and a last row that leads on
// from the list. Short of room only the rows scroll; the title and the last row stay in place.

import SwiftUI

struct OnboardingListCard<Rows: View, Footer: View>: View {
    let title: String
    @ViewBuilder let rows: () -> Rows
    @ViewBuilder let footer: () -> Footer

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityAddTraits(.isHeader)
            VStack(spacing: 0) {
                MokunScrollArea {
                    VStack(spacing: 0) {
                        Group(subviews: rows()) { rows in
                            ForEach(rows) { row in
                                if row.id != rows.first?.id { divider }
                                row
                            }
                        }
                    }
                }
                Group(subviews: footer()) { footer in
                    if !footer.isEmpty {
                        divider
                        footer
                    }
                }
            }
            .onboardingPanel()
        }
        .frame(maxWidth: .infinity)
    }

    private var divider: some View { MokunDivider().padding(.horizontal, 16) }
}

/// The last row of an `OnboardingListCard`: more of the list, or one of your own.
struct OnboardingListButton: View {
    let title: String
    /// Set where the row opens and closes the list above it.
    var isExpanded: Bool?
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                Text(title)
                if let isExpanded {
                    MokunSymbolImage(name: isExpanded ? "chevron.up" : "chevron.down", pointSize: MokunIconSize.chevron, weight: .semibold)
                }
            }
            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
            .frame(maxWidth: .infinity)
            .frame(height: 40)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.card))
    }
}
