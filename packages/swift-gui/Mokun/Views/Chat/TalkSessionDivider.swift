// Chat/TalkSessionDivider.swift
// The divider drawn above the first message of a talk session; the grouping is the kit's.

import MokunGUIKit
import SwiftUI

/// A label between two hairlines, the transcript's divider voice.
struct TalkConversationDivider: View {
    let title: String
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(spacing: 12) {
            MokunDivider()
            HStack(spacing: 6) {
                MokunSymbolImage(name: "waveform", pointSize: MokunIconSize.chevron, weight: .medium)
                Text(title)
                    .font(MokunType.chatChrome(fontSize, offset: -3, min: MokunType.caption, max: MokunType.bodySmall, weight: .medium))
            }
            .foregroundStyle(MokunTheme.inkMuted)
            .fixedSize()
            MokunDivider()
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
    }
}

/// Which talk session a message belongs to: the session's start (epoch, as `createdAt`).
struct TalkStamp: Codable, Hashable {
    let startedAt: TimeInterval
}
