// What a stored or streaming thought shows: container tags stripped, tool envelopes hidden.

import Foundation

// Compiled once: reasoning is sanitized on every live patch and parent body.
private func makeMarkupRegex(_ pattern: String, options: NSRegularExpression.Options = []) -> NSRegularExpression? {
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

private let closedChannelTagRegex = makeMarkupRegex(#"<channel\|>"#, options: [.caseInsensitive])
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

/// Removes channel and think tags and trims.
public func stripReasoningContainerTags(_ text: String) -> String {
    guard text.utf8.contains(UInt8(ascii: "<")) else {
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }
    var result = stripChannelMarkupTokens(text)
    result = replacingMarkupMatches(thinkingTagRegex, in: result)
    result = replacingMarkupMatches(thinkTagRegex, in: result)
    return result.trimmingCharacters(in: .whitespacesAndNewlines)
}

/// A real tool envelope, which is never thinking prose. Other JSON-like thoughts stay visible.
public func looksLikeStructuredToolEnvelope(_ text: String) -> Bool {
    // End checks walk only the edges; the body scans run for JSON-shaped text only.
    guard text.first(where: { !$0.isWhitespace }) == "{",
          text.last(where: { !$0.isWhitespace }) == "}" else { return false }
    guard text.contains("\"tool_calls\"") else { return false }
    return text.contains("\"reasoning\"") || text.contains("\"final_message\"")
}

public func displayableReasoningText(_ text: String?) -> String {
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

/// Collapsed thought line: always the HEAD of the thought, so a live row
/// reads as one stable line instead of a scrolling ticker.
public func thinkingPreviewText(_ text: String, limit: Int = 92) -> String {
    if looksLikeStructuredToolEnvelope(text) { return "" }
    let stripped = displayableReasoningText(thinkingPreviewWindow(text, limit: limit))
        .replacingOccurrences(of: "\n", with: " ")
        .replacingOccurrences(of: #"```[\s\S]*?```"#, with: " ", options: .regularExpression)
        .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
    guard !stripped.isEmpty else { return "" }
    if stripped.count <= limit { return stripped }
    return String(stripped.prefix(limit)).trimmingCharacters(in: .whitespacesAndNewlines) + "…"
}

/// The preview only shows the first `limit` characters, so sanitize a bounded
/// head window instead of the whole (possibly 100k-char) thought. The window
/// is aligned to the full text's ``` pairing, so fenced blocks drop out
/// exactly as they would in a full pass.
func thinkingPreviewWindow(_ text: String, limit: Int) -> String {
    let budget = max(limit * 16, 1_500)
    guard text.utf8.count > budget * 4 else { return text }
    var window = text.prefix(budget)
    if !fenceMarkerCount(in: window).isMultiple(of: 2),
       let open = window.range(of: "```", options: .backwards) {
        // A fence opened here closes past the window: a full pass removes it.
        window = window[..<open.lowerBound]
    }
    return String(window)
}

/// Count of ``` markers, byte-scanned (no regex, no allocation).
private func fenceMarkerCount(in text: Substring) -> Int {
    var count = 0
    var run = 0
    for byte in text.utf8 {
        if byte == UInt8(ascii: "`") {
            run += 1
            if run == 3 {
                count += 1
                run = 0
            }
        } else {
            run = 0
        }
    }
    return count
}
