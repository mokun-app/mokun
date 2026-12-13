// Chat/ComposerAgentPalette.swift
// The popup that completes a leading `@handle` with an agent (handle and title).

import SwiftUI

struct ComposerAgentPalette: View {
    let suggestions: [AgentMentionOption]
    let selectedIndex: Int
    let onSelect: (AgentMentionOption) -> Void

    private let rowHeight: CGFloat = MokunControlSize.menuRow

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: 8) {
                Image(systemName: "at")
                    .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .accessibilityHidden(true)
                Text("Start an automation")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                Spacer()
                Text("↑↓ ↵")
                    .font(MokunType.mono(MokunType.badge))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .padding(.horizontal, 6)
            .padding(.bottom, 2)

            // Scrolls when the room above the card is shorter than the list.
            ScrollView(.vertical, showsIndicators: false) {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(Array(suggestions.enumerated()), id: \.element.id) { index, option in
                        let isSelected = index == selectedIndex
                        Button { onSelect(option) } label: {
                            HStack(spacing: 10) {
                                Text(option.handle)
                                    .font(MokunType.mono(MokunType.label, weight: .semibold))
                                    .foregroundStyle(MokunTheme.ink)
                                Text(option.title)
                                    .font(MokunType.chrome(MokunType.label))
                                    .foregroundStyle(MokunTheme.inkSecondary)
                                    .lineLimit(1)
                                Spacer(minLength: 0)
                            }
                            .padding(.horizontal, 8)
                            .frame(maxWidth: .infinity, minHeight: rowHeight, alignment: .leading)
                            .background(
                                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                                    .fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("\(option.handle), \(option.title)")
                        .accessibilityAddTraits(isSelected ? .isSelected : [])
                    }
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .mokunElevation(.overlay)
                .overlay(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous).stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        )
    }
}
