import SwiftUI

/// What an answer still leaves open — todos not finished, checks that did not
/// run — as one card beneath the answer instead of a markdown list. Same
/// family as the other answer cards: panel surface, soft border, a status
/// chip per row (apricot for work in flight, attention for an unchecked part,
/// neutral for the rest). Its Tauri twin is `OpenWorkCard.tsx`.
struct OpenWorkCardView: View {
    let card: OpenWorkCardPresentation
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                MokunSymbolImage(name: "checklist", pointSize: MokunIconSize.inline, weight: .medium)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
                Text(card.heading)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            VStack(alignment: .leading, spacing: 6) {
                ForEach(Array(card.items.enumerated()), id: \.offset) { _, item in
                    row(item)
                }
            }
            if let more = card.more {
                Text(more)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
        .accessibilityElement(children: .combine)
        .padding(.top, 4)
    }

    private func row(_ item: OpenWorkCardItem) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            MokunChip(tone: Self.tone(item.status), size: .compact) {
                Text(item.statusLabel).lineLimit(1)
            }
            .fixedSize()
            Text(item.text)
                .font(MokunType.chatUi(fontSize))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
                .textSelection(.enabled)
        }
    }

    static func tone(_ status: String) -> MokunChipTone {
        switch status {
        case "in_progress": return .accent
        case "unverified": return .warning
        case "completed": return .success
        default: return .neutral
        }
    }
}
