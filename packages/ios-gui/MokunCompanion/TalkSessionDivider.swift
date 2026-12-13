import MokunGUIKit
import SwiftUI

/// A label between two hairlines, the transcript's divider voice (as the compaction divider).
struct TalkConversationDivider: View {
    let title: String

    var body: some View {
        HStack(spacing: CompanionSpace.s10) {
            line(leading: true)
            HStack(spacing: CompanionSpace.s6) {
                Image(systemName: "waveform")
                    .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .medium))
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                    .lineLimit(1)
            }
            .foregroundStyle(CompanionTheme.railInk)
            .fixedSize()
            line(leading: false)
        }
        .padding(.vertical, CompanionSpace.s4)
        .accessibilityElement(children: .combine)
    }

    private func line(leading: Bool) -> some View {
        LinearGradient(
            colors: [Color.clear, CompanionTheme.railInk.opacity(CompanionOpacity.tintStrong)],
            startPoint: leading ? .leading : .trailing, endPoint: leading ? .trailing : .leading)
            .frame(height: 1)
            .frame(minWidth: CompanionSpace.s12)
            .accessibilityHidden(true)
    }
}
