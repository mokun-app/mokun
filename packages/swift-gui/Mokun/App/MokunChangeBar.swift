// App/MokunChangeBar.swift
// The bar that floats over a page while it holds changes that are not saved: what they are, and what to do.

import SwiftUI

struct MokunChangeBar<Actions: View>: View {
    let text: String
    @ViewBuilder let actions: () -> Actions

    var body: some View {
        HStack(spacing: 12) {
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 8)
            actions()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
                .mokunElevation(.float)
        )
        .accessibilityElement(children: .contain)
    }
}
