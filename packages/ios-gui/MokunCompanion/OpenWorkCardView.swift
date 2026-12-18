import SwiftUI

/// The still-open note of a delivered answer as the runtime sends it
/// (`openWorkCard` on an assistant message): words already in the UI
/// language, one tone key per item.
struct OpenWorkCardPresentation: Codable, Hashable {
    let heading: String
    let items: [OpenWorkCardItem]
    /// The rest of the list, counted.
    var more: String? = nil
}

struct OpenWorkCardItem: Codable, Hashable {
    /// `pending` | `in_progress` | `completed` | `cancelled` | `unverified`; an unknown value reads neutral.
    let status: String
    let statusLabel: String
    let text: String
}

/// What an answer still leaves open — todos not finished, checks that did not run — as one card
/// beneath the answer. Mac twin: `OpenWorkCardView`; the words come from the runtime.
struct OpenWorkCardView: View {
    let card: OpenWorkCardPresentation
    let proseSize: CGFloat

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            Text(card.heading)
                .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                .foregroundStyle(CompanionTheme.inkSecondary)
            ForEach(Array(card.items.enumerated()), id: \.offset) { _, item in
                HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
                    chip(item)
                    Text(item.text)
                        .companionFont(CompanionTheme.chrome(proseSize))
                        .foregroundStyle(CompanionTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if let more = card.more {
                Text(more)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .padding(CompanionSpace.s10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            CompanionTheme.panelBackground.opacity(CompanionOpacity.nearSolid),
            in: RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
                .stroke(CompanionTheme.borderSoft, lineWidth: 1)
        )
        .accessibilityElement(children: .combine)
    }

    private func chip(_ item: OpenWorkCardItem) -> some View {
        let tone = Self.tone(item.status)
        return Text(item.statusLabel)
            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
            .foregroundStyle(tone ?? CompanionTheme.inkSecondary)
            .lineLimit(1)
            .padding(.horizontal, CompanionSpace.s8)
            .padding(.vertical, CompanionSpace.s4)
            .background((tone ?? CompanionTheme.panelMuted).opacity(tone == nil ? 1 : CompanionOpacity.tint),
                        in: RoundedRectangle(cornerRadius: CompanionRadius.segment, style: .continuous))
            .fixedSize()
    }

    /// Apricot for work in flight, attention for an unchecked part, success for done; nil is neutral.
    static func tone(_ status: String) -> Color? {
        switch status {
        case "in_progress": return CompanionTheme.accent
        case "unverified": return CompanionTheme.warning
        case "completed": return CompanionTheme.success
        default: return nil
        }
    }
}
