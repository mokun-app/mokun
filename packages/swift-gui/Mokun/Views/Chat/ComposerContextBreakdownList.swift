// Chat/ComposerContextBreakdownList.swift
// The popover's category list: one button row per part of the prompt that opens its
// items, then the free remainder of the window.

import SwiftUI

struct ComposerContextBreakdownList: View {
    let presentation: ContextBreakdownPresentation

    @State private var expanded: Set<String> = ["tools", "toolResults"]

    private enum Metrics {
        static let chevronColumn: CGFloat = 10
        static let swatch: CGFloat = 9
        static let percentColumn: CGFloat = 40
        static let rowGap: CGFloat = 8
        static let rowHeight: CGFloat = 26
        static let itemHeight: CGFloat = 22
        static let itemIndent: CGFloat = 4
        static let miniBar: CGFloat = 56
        static let miniBarHeight: CGFloat = 4
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(presentation.rows) { row in
                partButton(row)
                if expanded.contains(row.id), !row.items.isEmpty {
                    itemRows(row)
                }
            }
            freeRow
        }
    }

    // MARK: - Parts

    private func partButton(_ row: ContextBreakdownPresentation.PartRow) -> some View {
        let isOpen = expanded.contains(row.id)
        return Button {
            // Not animated: the popover sizes its window to fit, and an animated height loops AppKit's
            // constraint passes until it aborts the app.
            if isOpen { expanded.remove(row.id) } else { expanded.insert(row.id) }
        } label: {
            HStack(spacing: Metrics.rowGap) {
                Image(systemName: "chevron.right")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                    .foregroundStyle(MokunTier.detail.ink)
                    .rotationEffect(.degrees(isOpen ? 90 : 0))
                    .frame(width: Metrics.chevronColumn)
                    .accessibilityHidden(true)
                RoundedRectangle(cornerRadius: MokunRadius.glyph, style: .continuous)
                    .fill(row.tint.color)
                    .frame(width: Metrics.swatch, height: Metrics.swatch)
                labelAndMeta(row.label, row.meta, size: MokunType.caption, weight: .medium)
                Spacer(minLength: 0)
                figures(tokens: row.tokens, share: row.windowShare)
            }
            .frame(minHeight: Metrics.rowHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.badge))
        .accessibilityValue(isOpen ? String(localized: "Expanded") : String(localized: "Collapsed"))
    }

    private func itemRows(_ row: ContextBreakdownPresentation.PartRow) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            ForEach(row.items) { item in
                HStack(spacing: Metrics.rowGap) {
                    labelAndMeta(item.label, item.meta, size: MokunType.caption, weight: .regular)
                    Spacer(minLength: 0)
                    miniBar(share: item.share, tint: row.tint)
                    Text(ComposerContextPopover.compactNumber(item.tokens))
                        .font(MokunType.chrome(MokunType.caption, weight: .regular))
                        .monospacedDigit()
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .frame(minWidth: 40, alignment: .trailing)
                }
                .frame(minHeight: Metrics.itemHeight)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.leading, Metrics.itemIndent + Metrics.chevronColumn / 2 + Metrics.rowGap)
        .padding(.trailing, Metrics.percentColumn + Metrics.rowGap)
        .overlay(alignment: .leading) {
            Rectangle()
                .fill(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed))
                .frame(width: 1)
                .padding(.leading, Metrics.itemIndent + Metrics.chevronColumn / 2)
                .accessibilityHidden(true)
        }
        .padding(.bottom, 4)
    }

    private func miniBar(share: Double, tint: ContextBreakdownPresentation.Tint) -> some View {
        Capsule()
            .fill(MokunTheme.panelMuted.opacity(MokunOpacity.strong))
            .overlay(alignment: .leading) {
                Capsule().fill(tint.color).frame(width: max(2, Metrics.miniBar * share))
            }
            .frame(width: Metrics.miniBar, height: Metrics.miniBarHeight)
            .accessibilityHidden(true)
    }

    // MARK: - Free

    private var freeRow: some View {
        HStack(spacing: Metrics.rowGap) {
            Color.clear.frame(width: Metrics.chevronColumn)
            RoundedRectangle(cornerRadius: MokunRadius.glyph, style: .continuous)
                .strokeBorder(MokunTheme.inkMuted, lineWidth: 1)
                .frame(width: Metrics.swatch, height: Metrics.swatch)
                .accessibilityHidden(true)
            Text("Free")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
            Spacer(minLength: 0)
            figures(
                tokens: presentation.freeTokens,
                share: presentation.freeShare
            )
        }
        .frame(minHeight: Metrics.rowHeight)
        .accessibilityElement(children: .combine)
    }

    // MARK: - Shared pieces

    private func labelAndMeta(_ label: String, _ meta: String?, size: CGFloat, weight: Font.Weight) -> some View {
        HStack(spacing: 6) {
            Text(label)
                .font(MokunType.chrome(size, weight: weight))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            if let meta {
                Text(meta)
                    .font(MokunType.chrome(MokunType.sectionLabel))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .layoutPriority(1)
            }
        }
    }

    private func figures(tokens: Int, share: Double) -> some View {
        HStack(spacing: Metrics.rowGap) {
            Text(ComposerContextPopover.compactNumber(tokens))
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.ink)
            Text(ContextBreakdownPresentation.percentText(share, locale: ComposerContextPopover.displayLocale()))
                .font(MokunType.chrome(MokunType.sectionLabel))
                .monospacedDigit()
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: Metrics.percentColumn, alignment: .trailing)
        }
    }
}
