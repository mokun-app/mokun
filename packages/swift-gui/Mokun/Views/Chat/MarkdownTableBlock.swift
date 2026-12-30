// Chat/MarkdownTableBlock.swift
// Markdown table block rendering extracted from MarkdownRenderer.swift.

import MokunGUIKit
import SwiftUI

// MARK: - Table Block

/// Holds the last `MarkdownTableLayout` of a table block: `body` re-runs on every hover and width
/// change, and the layout depends only on the cell text and the font size.
final class TableLayoutMemo {
    private var key: Int?
    private var cached: MarkdownTableLayout?

    func layout(headers: [String], rows: [[String]], fontSize: CGFloat) -> MarkdownTableLayout {
        var hasher = Hasher()
        hasher.combine(headers)
        hasher.combine(rows)
        hasher.combine(fontSize)
        let next = hasher.finalize()
        if next == key, let cached { return cached }
        let built = MarkdownTableLayout(headers: headers, rows: rows, fontSize: fontSize)
        key = next
        cached = built
        return built
    }
}

struct TableBlock: View {
    let headers: [String]
    let alignments: [MarkdownText.TableAlignment]
    let rows: [[String]]
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.markdownBodyFace) private var bodyFace
    @Environment(\.transcriptFindNeedle) private var findNeedle
    @State private var isHovering = false
    @State private var containerWidth: CGFloat = 0
    @State private var layoutMemo = TableLayoutMemo()
    @State private var scrollExtent = ScrollEdgeExtent()

    private var tableSurface: Color {
        MokunTheme.windowBackground
    }

    private var tableHeaderBackground: Color {
        MokunTheme.panelMuted.opacity(MokunOpacity.nearSolid)
    }

    private var tableAlternateRowBackground: Color {
        MokunTheme.panelMuted.opacity(MokunOpacity.faint)
    }

    var body: some View {
        let layout = layoutMemo.layout(headers: headers, rows: rows, fontSize: fontSize)
        let scrolls = layout.needsHorizontalScroll(containerWidth: containerWidth)
        let widths = scrolls ? layout.naturalWidths : layout.resolvedWidths(for: containerWidth)

        Group {
            if scrolls {
                ScrollView(.horizontal, showsIndicators: true) {
                    // A definite width, not `fixedSize`: that proposes nil, so the cells'
                    // wrapped text is measured as one line and the rows come out too short.
                    tableGrid(layout: layout, scrolls: scrolls, widths: widths)
                        .frame(width: layout.naturalTotal)
                }
                .background(tableSurface)
                .scrollIndicators(isHovering ? .visible : .hidden, axes: .horizontal)
                .onScrollEdgeExtentChange(.horizontal) { scrollExtent = $0 }
                .scrollEdgeFade(scrollExtent, axis: .horizontal, animation: MokunMotion.quick)
            } else {
                tableGrid(layout: layout, scrolls: scrolls, widths: widths)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(tableSurface)
            }
        }
        .padding(.bottom, 6)
        .background(tableSurface)
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { containerWidth = $0 }
        .onHover { hovering in
            isHovering = hovering
        }
    }

    @ViewBuilder
    private func tableGrid(layout: MarkdownTableLayout, scrolls: Bool, widths: [CGFloat]) -> some View {
        VStack(spacing: 0) {
            tableRow(
                cells: (0..<layout.colCount).map { col in col < headers.count ? headers[col] : "" },
                isHeader: true,
                layout: layout,
                scrolls: scrolls,
                widths: widths
            )
            .background(tableHeaderBackground)

            tableDivider()

            ForEach(Array(rows.enumerated()), id: \.offset) { rowIdx, row in
                tableRow(
                    cells: (0..<layout.colCount).map { col in col < row.count ? row[col] : "" },
                    isHeader: false,
                    layout: layout,
                    scrolls: scrolls,
                    widths: widths,
                    rowIdx: rowIdx
                )
                if rowIdx < rows.count - 1 {
                    tableDivider()
                }
            }
        }
    }

    @ViewBuilder
    private func tableRow(
        cells: [String],
        isHeader: Bool,
        layout: MarkdownTableLayout,
        scrolls: Bool,
        widths: [CGFloat],
        rowIdx: Int? = nil
    ) -> some View {
        HStack(spacing: 0) {
            ForEach(0..<layout.colCount, id: \.self) { col in
                let text = col < cells.count ? cells[col] : ""
                let colWidth = columnWidth(from: widths, for: col)
                tableCell(text: text, column: col, isHeader: isHeader, isPath: layout.isPath(col))
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .frame(
                        minWidth: scrolls ? colWidth : 0,
                        maxWidth: scrolls ? colWidth : .infinity,
                        alignment: frameAlignment(for: col)
                    )
                    .layoutPriority(scrolls ? 0 : colWidth)
                    .frame(minHeight: 36)
                    .background(rowBackground(isHeader: isHeader, rowIdx: rowIdx))
                    .overlay(alignment: .trailing) {
                        if col < layout.colCount - 1 {
                            Rectangle()
                                .fill(MokunTheme.borderSoft.opacity(isHeader ? 0.85 : 0.65))
                                .frame(width: 1)
                        }
                    }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func tableDivider() -> some View {
        Rectangle()
            .fill(MokunTheme.border.opacity(MokunOpacity.nearSolid))
            .frame(height: 1)
            .frame(maxWidth: .infinity)
    }

    private func rowBackground(isHeader: Bool, rowIdx: Int?) -> Color {
        if isHeader { return .clear }
        guard let rowIdx else { return tableSurface }
        return rowIdx % 2 == 1 ? tableAlternateRowBackground : tableSurface
    }

    @ViewBuilder
    private func tableCell(text: String, column: Int, isHeader: Bool, isPath: Bool) -> some View {
        if isPath && !MarkdownTableText.containsLink(text) {
            TranscriptFindHighlight.text(MarkdownTableText.stripInlineMarkdown(text), needle: findNeedle)
                .font(MokunType.mono(
                    MokunType.proseMatchedMonoSize(fontSize),
                    weight: isHeader ? .semibold : .regular
                ))
                .foregroundStyle(isHeader ? MokunTheme.inkSecondary : MokunTheme.ink)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: frameAlignment(for: column))
        } else {
            MarkdownProseView(
                text,
                lineSpacingScale: 0.12,
                font: isHeader
                    ? MokunType.chatChrome(fontSize, offset: -1, min: MokunType.caption, max: 15, weight: .semibold)
                    : MokunTheme.bodyFont(MokunType.chatSize(fontSize, offset: -1, min: 12, max: 18), face: bodyFace),
                foreground: isHeader ? MokunTheme.inkSecondary : nil
            )
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: frameAlignment(for: column))
        }
    }

    private func frameAlignment(for column: Int) -> Alignment {
        switch markdownAlignment(for: column) {
        case .center: return .center
        case .trailing: return .trailing
        case .leading: return .leading
        }
    }

    private func columnWidth(from widths: [CGFloat], for column: Int) -> CGFloat {
        guard widths.indices.contains(column) else { return 128 }
        return widths[column]
    }

    private func markdownAlignment(for column: Int) -> MarkdownText.TableAlignment {
        column < alignments.count ? alignments[column] : .leading
    }
}
