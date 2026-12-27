import MokunGUIKit
import SwiftUI

/// Chips under the newest turn for a `suggest_followups` row
/// (`presentation.followUps`). A click sends the text through the composer's own
/// send path; an older turn or a running turn shows nothing.
struct FollowUpChips: View {
    let rowOrder: Int
    let followUps: FollowUpsPresentation

    @Environment(\.chatSessionFacts) private var session
    @Environment(\.composerCommands) private var composer

    private var isVisible: Bool {
        FollowUpChipsPolicy.isVisible(
            rowOrder: rowOrder,
            lastUserOrder: session.lastUserOrder,
            isGenerating: session.generating
        )
    }

    var body: some View {
        let visible = isVisible
        Group {
            if visible, !followUps.suggestions.isEmpty {
                FollowUpChipsFlow(suggestions: followUps.suggestions) { text in
                    composer?.send(text)
                }
                .transition(.opacity.combined(with: .offset(y: 4)))
            }
        }
        .animation(MokunMotion.standard, value: visible)
        .padding(.horizontal, ChatGutter.rowHorizontal)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct FollowUpChipsFlow: View {
    let suggestions: [String]
    let onSelect: (String) -> Void

    var body: some View {
        FlowLayout(spacing: 8) {
            ForEach(Array(suggestions.enumerated()), id: \.offset) { _, text in
                Button { onSelect(text) } label: {
                    HStack(spacing: 6) {
                        MokunSymbolImage(name: "arrow.turn.down.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .accessibilityHidden(true)
                        Text(text)
                            .lineLimit(1)
                    }
                }
                .buttonStyle(FollowUpChipStyle())
            }
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Suggested follow-ups")
    }
}

private struct FollowUpChipStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        FollowUpChipBody(label: configuration.label, isPressed: configuration.isPressed)
    }
}

private struct FollowUpChipBody<Label: View>: View {
    let label: Label
    let isPressed: Bool

    @State private var isHovered = false

    var body: some View {
        label
            .font(MokunType.chrome(MokunType.label))
            .foregroundStyle(MokunTheme.ink)
            .padding(.horizontal, 12)
            .frame(minHeight: MokunControlSize.compactPill)
            .background(Capsule().fill(isHovered || isPressed ? MokunTheme.panelMuted : MokunTheme.panelBackground))
            .overlay(Capsule().stroke(isHovered ? MokunTheme.border : MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .contentShape(Capsule())
            .scaleEffect(isPressed ? 0.97 : 1)
            .onHover { isHovered = $0 }
            .animation(MokunMotion.quick, value: isHovered)
            .animation(MokunMotion.quick, value: isPressed)
            .focusEffectDisabled()
    }
}
