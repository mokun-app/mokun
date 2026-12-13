// Chat/MarkdownToolMarkupStripping.swift
// Strips tool-call and channel markup that local models emit inline in the
// assistant text stream, before Markdown parsing.

import Foundation
import os


private let channelMarkerPattern = #"<\|?channel\|?>\s*(thought|analysis|commentary|final)\b\s*(?:<\|?message\|?>)?"#

// Compiled once: the strip pipeline runs on every streamed update and every
// parent body.
private func makeMarkupRegex(_ pattern: String, _ options: NSRegularExpression.Options = []) -> NSRegularExpression? {
    try? NSRegularExpression(pattern: pattern, options: options)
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

private let channelMarkerRegex = makeMarkupRegex(channelMarkerPattern, [.caseInsensitive])
private let closedChannelTagRegex = makeMarkupRegex(#"<channel\|>"#, [.caseInsensitive])
private let channelTokenRegexes: [NSRegularExpression?] = [
    makeMarkupRegex(#"<\|?channel\|?>\s*(?:(?:thought|analysis|commentary|final)\b)?\s*(?:<\|?message\|?>)?"#),
    makeMarkupRegex(#"</channel>"#),
    makeMarkupRegex(#"</?message>|<\|(?:message|end)\|>"#),
]
private let toolBlockRegexes: [NSRegularExpression?] = [
    makeMarkupRegex(#"<tool_call>[\s\S]*?</tool_call>"#),
    makeMarkupRegex(#"<function=[^>]*>[\s\S]*?</function>"#),
    makeMarkupRegex(#"<functioncall>[\s\S]*?</functioncall>"#),
    makeMarkupRegex(#"<parameter=[^>]*>[\s\S]*?</parameter>"#),
    makeMarkupRegex(#"<thinking>[\s\S]*?</thinking>"#),
    makeMarkupRegex(#"<think>[\s\S]*?</think>"#),
]
private let reactBlockRegex = makeMarkupRegex(#"\[tools\][\s\S]*?\[/tools\]"#, [.caseInsensitive])
private let reactOpenerRegex = makeMarkupRegex(#"(?m)^\[tools\][ \t]*$"#)
private let reactCloserRegex = makeMarkupRegex(#"\[/tools\]"#, [.caseInsensitive])
private let toolOpenerRegex = makeMarkupRegex(#"(?m)^[ \t]*<(?:tool_call|functioncall|function=|parameter=)"#)
private let toolOpenerInlineRegex = makeMarkupRegex(
    #"(?<!`)<(?:(?:tool_call|functioncall)>?\s*(?:[{<]|\z)|function=[\w.:-]+>|parameter=[\w.:-]+>)"#
)
private let strayToolTagRegexes: [NSRegularExpression?] = [
    makeMarkupRegex(#"</?tool_call>"#),
    makeMarkupRegex(#"</?functioncall>"#),
    makeMarkupRegex(#"</?function>"#),
    makeMarkupRegex(#"<function=[^>]*>"#),
    makeMarkupRegex(#"<parameter=[^>]*>"#),
    makeMarkupRegex(#"</parameter>"#),
    makeMarkupRegex(#"</?thinking>"#),
]
private let thinkingTagRegex = makeMarkupRegex(#"</?thinking>"#)
private let thinkTagRegex = makeMarkupRegex(#"</?think>"#)

private func normalizeChannelMarkup(_ text: String) -> String {
    replacingMarkupMatches(closedChannelTagRegex, in: text, with: "<channel>final\n")
}

func stripChannelMarkupTokens(_ text: String) -> String {
    var result = normalizeChannelMarkup(text)
    for regex in channelTokenRegexes { result = replacingMarkupMatches(regex, in: result) }
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
}

func stripChannelMarkupForDisplay(_ text: String) -> String {
    let normalizedText = normalizeChannelMarkup(text)
    guard let regex = channelMarkerRegex else {
        return stripChannelMarkupTokens(normalizedText)
    }
    let nsText = normalizedText as NSString
    let matches = regex.matches(
        in: normalizedText,
        range: NSRange(location: 0, length: nsText.length)
    )
    guard !matches.isEmpty else {
        return stripChannelMarkupTokens(normalizedText)
    }

    let firstMarkerStart = matches.first?.range.location ?? 0
    let visiblePrefix = nsText.substring(to: firstMarkerStart)
    let hasVisiblePrefix = !stripChannelMarkupTokens(visiblePrefix).isEmpty
    if let finalMatch = matches.reversed().first(where: { match in
        guard match.numberOfRanges > 1 else { return false }
        return nsText.substring(with: match.range(at: 1)).lowercased() == "final"
    }) {
        let start = finalMatch.range.location + finalMatch.range.length
        let finalContent = stripChannelMarkupTokens(nsText.substring(from: start))
        guard hasVisiblePrefix else { return finalContent }
        return [stripChannelMarkupTokens(visiblePrefix), finalContent]
            .filter { !$0.isEmpty }
            .joined(separator: "\n\n")
    }

    if let hiddenMatch = matches.first(where: { match in
        guard match.numberOfRanges > 1 else { return false }
        return ["thought", "analysis", "commentary"].contains(
            nsText.substring(with: match.range(at: 1)).lowercased()
        )
    }) {
        return stripChannelMarkupTokens(nsText.substring(to: hiddenMatch.range.location))
    }

    return stripChannelMarkupTokens(normalizedText)
}

/// Legacy defense: the runtime already strips provider wire markup from live
/// and final assistant text (`StreamingDisplaySanitizer`,
/// `sanitizeUserVisibleAssistantText`); this pass only covers text it did
/// not sanitize (older stored transcripts). Strip XML tool call markup that local models (Qwen3,
/// LM Studio variants) emit inline in the text stream.
///
/// Handles all formats:
///   <tool_call>...</tool_call>
///   <function=NAME>...</function>   (Qwen3 omits opening <tool_call>)
///   <functioncall>...</functioncall>
///   <thinking>...</thinking>        (reasoning tags that leak into content)
///   Stray orphaned opening/closing tags
func stripXmlToolMarkup(_ text: String, memoize: Bool = true) -> String {
    // Every pattern below needs a `<` or a ReAct `tools]` marker. Plain prose
    // skips ~20 regex passes; only the trailing trim applies.
    guard mayContainToolOrChannelMarkup(text) else {
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    // Live stream bodies change every update — caching them only evicts
    // finished messages.
    guard memoize else { return stripXmlToolMarkupUncached(text) }
    let key = text as NSString
    if let hit = strippedMarkupCache.object(forKey: key) { return hit as String }
    strippedMarkupMisses.withLock { $0 += 1 }
    let result = stripXmlToolMarkupUncached(text)
    strippedMarkupCache.setObject(result as NSString, forKey: key, cost: text.utf8.count + result.utf8.count)
    return result
}

/// Two `memchr` scans, because it runs over whole message bodies on every
/// stream frame and every body of a finished row: Foundation's case-insensitive
/// `range(of:)` costs milliseconds per 70 KB, and a Swift byte loop is slow in
/// debug builds.
func mayContainToolOrChannelMarkup(_ text: String) -> Bool {
    var text = text
    return text.withUTF8 { bytes in
        guard let base = bytes.baseAddress else { return false }
        if memchr(base, Int32(UInt8(ascii: "<")), bytes.count) != nil { return true }
        var searched = 0
        while searched < bytes.count,
              let hit = memchr(base + searched, Int32(UInt8(ascii: "]")), bytes.count - searched) {
            let index = base.distance(to: hit.assumingMemoryBound(to: UInt8.self))
            if endsReactToolsMarker(bytes, closingAt: index) { return true }
            searched = index + 1
        }
        return false
    }
}

/// ASCII case-insensitive `tools` right before the `]` at `index`.
private func endsReactToolsMarker(_ bytes: UnsafeBufferPointer<UInt8>, closingAt index: Int) -> Bool {
    guard index >= 5 else { return false }
    return zip(bytes[(index - 5)..<index], "tools".utf8).allSatisfy { ($0 | 0x20) == $1 }
}

// MarkdownText strips in `init`, i.e. on every parent body — memoize like the
// parse cache below. NSCache is thread-safe; the binding is the only unsafe part.
// Bounded by bytes: a rebuild strips every loaded message, so an entry cap
// below the row count evicts each text before the next pass reaches it.
/// Cache misses so far (the working-set test reads the difference).
let strippedMarkupMisses = OSAllocatedUnfairLock(initialState: 0)
private nonisolated(unsafe) let strippedMarkupCache: NSCache<NSString, NSString> = {
    let cache = NSCache<NSString, NSString>()
    cache.totalCostLimit = 48 * 1024 * 1024
    return cache
}()

private func stripXmlToolMarkupUncached(_ text: String) -> String {
    let channelFree = stripChannelMarkupForDisplay(text)
    guard channelFree.utf8.contains(where: { $0 == UInt8(ascii: "`") || $0 == UInt8(ascii: "~") }) else {
        return stripToolMarkupSegment(channelFree)
    }
    // Fenced code that documents the tags is answer text, not leaked markup.
    let lines = channelFree.components(separatedBy: "\n")
    var pieces: [String] = []
    var prose: [String] = []
    func flushProse() {
        guard !prose.isEmpty else { return }
        // The blank line that separates prose from a fence is kept: only the markup goes.
        let segment = prose.joined(separator: "\n")
        let stripped = stripToolMarkupSegment(segment)
        if !stripped.isEmpty {
            let lead = segment.prefix(while: \.isWhitespace)
            let trail = segment.reversed().prefix(while: \.isWhitespace).reversed()
            pieces.append(String(lead) + stripped + String(trail))
        }
        prose = []
    }
    var index = 0
    while index < lines.count {
        guard let open = MarkdownText.fenceRun(in: lines[index], maxIndent: MarkdownText.fenceIndentLimit),
              !(open.marker == "`" && open.info.contains("`")) else {
            prose.append(lines[index])
            index += 1
            continue
        }
        let close = MarkdownText.closingFenceIndex(lines: lines, after: index, open: (open.marker, open.length))
            ?? (lines.count - 1)
        flushProse()
        pieces.append(lines[index...close].joined(separator: "\n"))
        index = close + 1
    }
    flushProse()
    return pieces.filter { !$0.isEmpty }.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
}

private func stripToolMarkupSegment(_ text: String) -> String {
    var result = text
    for regex in toolBlockRegexes { result = replacingMarkupMatches(regex, in: result) }

    // ReAct `[tools] … [/tools]` plain-text tool calls (local models).
    result = replacingMarkupMatches(reactBlockRegex, in: result)
    // Backstop for an unterminated ReAct block: only strip from a block opener
    // at line start (the shape the runtime emits). A bare `[tools]` inside a
    // sentence is prose (a "Tools" heading, a config reference) and used to
    // truncate every answer that legitimately contained it.
    if let cut = firstMarkupMatchStart(reactOpenerRegex, in: result) {
        result = String(result[..<cut]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    result = replacingMarkupMatches(reactCloserRegex, in: result)

    // A tag opens a leaked call at line start or when it is followed by a call
    // body; a tag named mid-sentence ("the <tool_call> tag") is prose.
    let cuts = [toolOpenerRegex, toolOpenerInlineRegex].compactMap { firstMarkupMatchStart($0, in: result) }
    if let cut = cuts.min() {
        result = String(result[..<cut]).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    for regex in strayToolTagRegexes { result = replacingMarkupMatches(regex, in: result) }
    // Removing a trailing tool block leaves the whitespace that preceded it.
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
}

private func firstMarkupMatchStart(_ regex: NSRegularExpression?, in text: String) -> String.Index? {
    guard let regex,
          let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length))
    else { return nil }
    return Range(match.range, in: text)?.lowerBound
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
