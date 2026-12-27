// Chat/MarkdownToolMarkupStripping.swift
// The bounded live-reasoning tail and the inline-markdown render cache.

import MokunGUIKit
import Foundation
import os

/// Keep each live-thinking Markdown render bounded. The full reasoning remains
/// in the turn state and is hydrated from the fidelity plane after completion.
let maximumLiveReasoningRenderCharacters = 4_000

func boundedLiveReasoningTail(_ text: String, limit: Int = maximumLiveReasoningRenderCharacters) -> String {
    guard limit > 0 else { return "" }
    let marker = String(localized: "Earlier reasoning omitted from live view…") + "\n\n"
    let tailLimit = max(1, limit - marker.count)
    guard let start = text.index(text.endIndex, offsetBy: -tailLimit, limitedBy: text.startIndex),
          start != text.startIndex else {
        return text
    }
    return marker + String(text[snappedWindowStart(in: text, from: start)...])
}

/// A window whose start slides with every token changes every markdown block
/// in it. Snapping to the next paragraph (else line) break inside the first
/// half keeps the leading blocks byte-stable until the start passes them.
func snappedWindowStart(in text: String, from start: String.Index) -> String.Index {
    let window = text[start...]
    let half = window.index(window.startIndex, offsetBy: window.count / 2, limitedBy: window.endIndex) ?? window.endIndex
    let head = window[..<half]
    if let paragraph = head.range(of: "\n\n") {
        var resume = paragraph.upperBound
        while resume < text.endIndex, text[resume] == "\n" { resume = text.index(after: resume) }
        return resume
    }
    if let line = head.firstIndex(of: "\n") { return text.index(after: line) }
    return start
}

/// Memo for `InlineMarkdown`'s attributed prose: every parent body re-runs it,
/// and the result depends only on the text, the size and the citation set.
enum InlineMarkdownTintCache {
    private final class Box: Sendable {
        let value: AttributedString?
        init(_ value: AttributedString?) { self.value = value }
    }

    private nonisolated(unsafe) static let cache: NSCache<NSString, Box> = {
        let cache = NSCache<NSString, Box>()
        cache.countLimit = 512
        return cache
    }()

    static func value(
        text: String,
        fontSize: CGFloat,
        citationSources: [MessageCitation],
        build: () -> AttributedString?
    ) -> AttributedString? {
        let citations = citationSources.map(\.url).joined(separator: "\u{1}")
        let key = "\(fontSize)\u{2}\(citations)\u{2}\(text)" as NSString
        if let hit = cache.object(forKey: key) { return hit.value }
        let built = build()
        cache.setObject(Box(built), forKey: key)
        return built
    }
}
