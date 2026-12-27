// Chat/MarkdownToolMarkupStripping.swift
// Container tags and structured envelopes that stored reasoning can still carry, plus the
// reasoning and inline-markdown render caches.

import MokunGUIKit
import Foundation
import os

// Compiled once: reasoning is sanitized on every live patch and parent body.
private func makeMarkupRegex(_ pattern: String) -> NSRegularExpression? {
    try? NSRegularExpression(pattern: pattern)
}

private func replacingMarkupMatches(
    _ regex: NSRegularExpression?,
    in text: String,
    with template: String = ""
) -> String {
    guard let regex else { return text }
    return regex.stringByReplacingMatches(
        in: text,
        range: NSRange(location: 0, length: (text as NSString).length),
        withTemplate: template
    )
}

private let closedChannelTagRegex = try? NSRegularExpression(pattern: #"<channel\|>"#, options: [.caseInsensitive])
private let channelTokenRegexes: [NSRegularExpression?] = [
    makeMarkupRegex(#"<\|?channel\|?>\s*(?:(?:thought|analysis|commentary|final)\b)?\s*(?:<\|?message\|?>)?"#),
    makeMarkupRegex(#"</channel>"#),
    makeMarkupRegex(#"</?message>|<\|(?:message|end)\|>"#),
]
private let thinkingTagRegex = makeMarkupRegex(#"</?thinking>"#)
private let thinkTagRegex = makeMarkupRegex(#"</?think>"#)

private func stripChannelMarkupTokens(_ text: String) -> String {
    var result = replacingMarkupMatches(closedChannelTagRegex, in: text, with: "<channel>final\n")
    for regex in channelTokenRegexes { result = replacingMarkupMatches(regex, in: result) }
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
}

func stripReasoningContainerTags(_ text: String) -> String {
    guard text.utf8.contains(UInt8(ascii: "<")) else {
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    var result = stripChannelMarkupTokens(text)
    result = replacingMarkupMatches(thinkingTagRegex, in: result)
    result = replacingMarkupMatches(thinkTagRegex, in: result)
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
}

func looksLikeStructuredToolEnvelope(_ text: String) -> Bool {
    // End checks walk only the edges; the body scans run for JSON-shaped text only.
    guard text.first(where: { !$0.isWhitespace }) == "{",
          text.last(where: { !$0.isWhitespace }) == "}" else { return false }
    guard text.contains("\"tool_calls\"") else { return false }
    return text.contains("\"reasoning\"") || text.contains("\"final_message\"")
}

func displayableReasoningText(_ text: String?) -> String {
    guard let text, !text.isEmpty else { return "" }
    // One live think is sanitized by several rail helpers per patch; the memo
    // turns those repeats into one pass. Short texts are cheaper than the lookup.
    let memoize = text.utf8.count >= displayableReasoningMemoMinBytes
    let key = text as NSString
    if memoize, let hit = displayableReasoningCache.object(forKey: key) { return hit as String }
    let trimmed = stripReasoningContainerTags(text.trimmingCharacters(in: .whitespacesAndNewlines))
    let result = trimmed.isEmpty || looksLikeStructuredToolEnvelope(trimmed) ? "" : trimmed
    if memoize { displayableReasoningCache.setObject(result as NSString, forKey: key) }
    return result
}

private let displayableReasoningMemoMinBytes = 2_048

private nonisolated(unsafe) let displayableReasoningCache: NSCache<NSString, NSString> = {
    let cache = NSCache<NSString, NSString>()
    cache.countLimit = 32
    return cache
}()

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
