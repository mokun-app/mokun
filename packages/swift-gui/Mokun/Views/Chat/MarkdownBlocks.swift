// Chat/MarkdownBlocks.swift
// Bullet / numbered list and blockquote block views extracted from MarkdownRenderer.swift.

import MokunGUIKit
import SwiftUI

// MARK: - Bullet List Block

struct BulletListBlock: View {
    let items: [MarkdownText.ListItem]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: MokunType.listItemGap(chatPoints: fontSize)) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                BulletListItemRow(item: item)
            }
        }
    }
}

/// Single bullet list item — extracted to avoid `let` in ViewBuilder.
private struct BulletListItemRow: View {
    let item: MarkdownText.ListItem
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.markdownBodyFace) private var bodyFace

    var body: some View {
        VStack(alignment: .leading, spacing: MokunType.listItemGap(chatPoints: fontSize)) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                switch item.kind {
                case .plain:
                    if let number = item.number {
                        Text("\(number).")
                            .font(MokunTheme.bodyFont(fontSize, face: bodyFace, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                            .frame(minWidth: 20, alignment: .trailing)
                    } else {
                        Text("•")
                            .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                            .frame(width: 10, alignment: .center)
                    }
                case .taskUnchecked:
                    Image(systemName: "square")
                        .font(MokunType.glyph(MokunIconSize.inline))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: 14, alignment: .center)
                        .accessibilityHidden(true)
                case .taskChecked:
                    Image(systemName: "checkmark.square.fill")
                        .font(MokunType.glyph(MokunIconSize.inline))
                        .foregroundStyle(MokunTheme.success)
                        .frame(width: 14, alignment: .center)
                        .mokunStatus(.done)
                }
                MarkdownProseView(item.text)
                    .strikethrough(item.kind == .taskChecked, color: MokunTheme.inkMuted)
                    .foregroundStyle(item.kind == .taskChecked ? MokunTheme.inkMuted : MokunTheme.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            if !item.children.isEmpty {
                BulletListBlock(items: item.children)
                    .padding(.leading, 20)
            }
        }
    }
}

// MARK: - Numbered List Block

struct NumberedListBlock: View {
    let items: [(Int, MarkdownText.ListItem)]
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.markdownBodyFace) private var bodyFace

    var body: some View {
        VStack(alignment: .leading, spacing: MokunType.listItemGap(chatPoints: fontSize)) {
            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                VStack(alignment: .leading, spacing: MokunType.listItemGap(chatPoints: fontSize)) {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text("\(item.0).")
                            .font(MokunTheme.bodyFont(fontSize, face: bodyFace, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                            .frame(minWidth: 20, alignment: .trailing)
                        MarkdownProseView(item.1.text)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if !item.1.children.isEmpty {
                        BulletListBlock(items: item.1.children)
                            .padding(.leading, 20)
                    }
                }
            }
        }
    }
}

// MARK: - Blockquote Block

struct BlockquoteBlock: View {
    let blocks: [MarkdownText.Block]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            RoundedRectangle(cornerRadius: MokunRadius.tick, style: .continuous)
                .fill(MokunTheme.border)
                .frame(width: 3)

            // Reached only when the quote holds an island (code, table…);
            // text-only quotes render inside the flow run with drawn bars.
            MarkdownBlockStack(blocks: blocks)
                .foregroundStyle(MokunTheme.inkSecondary)
                .environment(\.markdownProseForeground, MokunTheme.inkSecondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 2)
    }
}
