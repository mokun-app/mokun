// Chat/MarkdownFlowSegments.swift
// Groups parsed markdown blocks into selection segments. Consecutive text
// blocks (prose, headings, lists, quotes, rules) form one *flow* run that
// renders in a single text view, so a drag-selection spans paragraphs and list
// items the way it does in a browser. Code, tables, diagrams, math, images,
// HTML, details and footnotes stay *islands* with their own views.
//
// Inline math is the one text-level exception: KaTeX renders it in a web view,
// so a text block containing it stays an island while the math assets ship.

import Foundation

enum MarkdownFlowSegments {
    struct FlowItem: Sendable {
        let block: MarkdownText.Block
        /// Section divider above an H1/H2 (see `MarkdownText.shouldShowSectionSeparator`).
        let dividerBefore: Bool
    }

    enum Segment: Sendable {
        case flow([FlowItem])
        case island(MarkdownText.Block, dividerBefore: Bool)
    }

    nonisolated static func build(
        _ blocks: [MarkdownText.Block],
        sectionDividers: Bool,
        inlineMathRenders: Bool
    ) -> [Segment] {
        var segments: [Segment] = []
        var run: [FlowItem] = []
        for (index, block) in blocks.enumerated() {
            if isEmptyProse(block) { continue }
            let divider = sectionDividers
                && MarkdownText.shouldShowSectionSeparator(before: block, at: index, in: blocks)
            if isFlow(block, inlineMathRenders: inlineMathRenders) {
                run.append(FlowItem(block: block, dividerBefore: divider))
            } else {
                if !run.isEmpty {
                    segments.append(.flow(run))
                    run = []
                }
                segments.append(.island(block, dividerBefore: divider))
            }
        }
        if !run.isEmpty { segments.append(.flow(run)) }
        return segments
    }

    nonisolated static func isFlow(_ block: MarkdownText.Block, inlineMathRenders: Bool) -> Bool {
        func text(_ value: String) -> Bool {
            !(inlineMathRenders && InlineMarkdown.containsInlineMath(value))
        }
        func items(_ list: [MarkdownText.ListItem]) -> Bool {
            list.allSatisfy { text($0.text) && items($0.children) }
        }
        switch block {
        case .prose(let value), .heading(_, let value):
            return text(value)
        case .rule:
            return true
        case .bulletList(let list):
            return items(list)
        case .numberedList(let list):
            return items(list.map(\.1))
        case .blockquote(let inner):
            return inner.allSatisfy { isFlow($0, inlineMathRenders: inlineMathRenders) }
        case .code, .mermaid, .math, .image, .html, .details, .table, .footnotes:
            return false
        }
    }

    private nonisolated static func isEmptyProse(_ block: MarkdownText.Block) -> Bool {
        guard case .prose(let value) = block else { return false }
        return value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}
