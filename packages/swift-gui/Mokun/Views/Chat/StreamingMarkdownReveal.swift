import Foundation

enum StreamingMarkdownReveal {
    static func visibleTarget(from text: String, hideActiveTrailingTables: Bool = true) -> String {
        let tableSafeText = hideActiveTrailingTables ? hideActiveTrailingTable(in: text) : text
        return hideActiveTrailingDeferredBlock(in: tableSafeText)
    }

    static func hasActiveTrailingTable(in text: String) -> Bool {
        activeTrailingTableRange(in: text) != nil
    }

    /// Backlog beyond which the reveal jumps straight to the end.
    ///
    /// During live generation this never triggers: a local model emits roughly
    /// 120–320 chars/s and the curve below runs at 400+, so the backlog stays
    /// small. It only fires when a large text arrives at once (session restore,
    /// resumed stream, the settling reveal) — and there the content already
    /// exists, so typing it out is just making the user wait.
    ///
    /// Measured drain times for the curve below (60fps, no snap):
    ///   500 chars 1.8s · 1000 3.0s · 2500 5.7s · 5000 9.1s · 40000 48s.
    /// 2000 is where the wait stops feeling like pacing and starts feeling stuck.
    static let snapRevealThreshold = 2_000

    /// Catch-up curve in characters per second: `base + gain × √backlog`,
    /// capped at `max`. The 900 c/s cap keeps the curve rising for backlogs
    /// past ~1850 chars (where it matters) while short answers (≤1000 chars)
    /// still drain in 3.0s.
    static let smoothRevealBaseRate = 110.0
    static let smoothRevealBacklogGain = 10.0
    static let smoothRevealMaxRate = 900.0

    /// Continuous catch-up: speed scales smoothly with backlog instead of
    /// jumping between tiers, so the reveal never audibly "changes gear".
    static func smoothRevealStep(forRemainingCharacters remaining: Int, elapsed: TimeInterval) -> Int {
        let charactersPerSecond = min(smoothRevealMaxRate, smoothRevealBaseRate + sqrt(Double(remaining)) * smoothRevealBacklogGain)
        let frameBudget = Int((charactersPerSecond * elapsed).rounded(.up))
        return max(1, frameBudget)
    }

    // MARK: - Atomic block reveal (integer offsets, O(block) only at block start)

    /// When the reveal position sits at the start of a structure that must not
    /// be shown half-finished (table, mermaid/html fence, $$ math), return the
    /// offset just past its end so the caller reveals it in one frame.
    static func atomicBlockEnd(in chars: [Character], from offset: Int) -> Int? {
        guard offset < chars.count else { return nil }
        var start = offset
        while start < chars.count, chars[start].isWhitespace { start += 1 }
        guard start < chars.count else { return nil }

        if let end = deferredFenceEnd(in: chars, at: start) { return end }
        if let end = mathBlockEnd(in: chars, at: start) { return end }
        if let end = tableEnd(in: chars, at: start) { return end }
        if let end = imageMarkdownEnd(in: chars, at: start) { return end }
        return nil
    }

    /// A complete `![alt](url)` reveals in one frame — otherwise the long file://
    /// URL streams char-by-char as raw text before it parses into an image.
    private static func imageMarkdownEnd(in chars: [Character], at start: Int) -> Int? {
        guard start + 1 < chars.count, chars[start] == "!", chars[start + 1] == "[" else { return nil }
        var index = start + 2
        while index < chars.count, chars[index] != "]" {
            if chars[index] == "\n" { return nil }
            index += 1
        }
        guard index + 1 < chars.count, chars[index] == "]", chars[index + 1] == "(" else { return nil }
        index += 2
        while index < chars.count, chars[index] != ")" {
            if chars[index] == "\n" { return nil }
            index += 1
        }
        guard index < chars.count, chars[index] == ")" else { return nil }
        return index + 1
    }

    private static func matches(_ chars: [Character], at index: Int, _ literal: String) -> Bool {
        let literalChars = Array(literal)
        guard index + literalChars.count <= chars.count else { return false }
        for (offset, char) in literalChars.enumerated() {
            // Case-insensitive ASCII compare (fence keywords are ASCII).
            if String(chars[index + offset]).lowercased() != String(char).lowercased() { return false }
        }
        return true
    }

    private static func deferredFenceEnd(in chars: [Character], at start: Int) -> Int? {
        let openers = ["```mermaid", "```html", "```htm"]
        guard openers.contains(where: { matches(chars, at: start, $0) }) else { return nil }
        // Find end of opener line, then the closing fence.
        var index = start
        while index < chars.count, chars[index] != "\n" { index += 1 }
        while index < chars.count {
            if chars[index] == "\n", matches(chars, at: index + 1, "```") {
                var end = index + 4
                while end < chars.count, chars[end] != "\n" { end += 1 }
                return end
            }
            index += 1
        }
        return nil
    }

    private static func mathBlockEnd(in chars: [Character], at start: Int) -> Int? {
        guard matches(chars, at: start, "$$") else { return nil }
        var index = start + 2
        while index + 1 < chars.count {
            if chars[index] == "$", chars[index + 1] == "$" { return index + 2 }
            index += 1
        }
        return nil
    }

    private static func tableEnd(in chars: [Character], at start: Int) -> Int? {
        guard chars[start] == "|" else { return nil }
        if start > 0, chars[start - 1] != "\n" { return nil }

        var lines: [(start: Int, end: Int)] = []
        var lineStart = start
        var index = start
        while index <= chars.count {
            if index == chars.count || chars[index] == "\n" {
                lines.append((lineStart, index))
                lineStart = index + 1
                let line = String(chars[lines[lines.count - 1].start..<lines[lines.count - 1].end])
                let trimmed = line.trimmingCharacters(in: .whitespaces)
                if !(trimmed.hasPrefix("|") && trimmed.hasSuffix("|") && trimmed.count > 2) {
                    lines.removeLast()
                    break
                }
            }
            index += 1
        }

        guard lines.count >= 2 else { return nil }
        let separator = String(chars[lines[1].start..<lines[1].end]).trimmingCharacters(in: .whitespaces)
        let inner = separator.trimmingCharacters(in: CharacterSet(charactersIn: "|"))
        guard separator.hasPrefix("|"), separator.hasSuffix("|"), !inner.isEmpty,
              inner.allSatisfy({ $0 == "-" || $0 == ":" || $0 == " " || $0 == "|" }) else {
            return nil
        }
        return lines[lines.count - 1].end
    }

    /// `text` as painted while it is revealed: a link at its end whose address is still arriving
    /// shows as its label, so no raw address runs through the prose.
    static func withUnfinishedLinkAsLabel(_ text: String) -> String {
        guard let address = text.range(of: "](", options: .backwards),
              !text[address.upperBound...].contains(where: { $0 == ")" || $0 == "\n" }) else { return text }
        let line = text[(text.range(of: "\n", options: .backwards)?.upperBound ?? text.startIndex)..<address.lowerBound]
        guard let opener = line.lastIndex(of: "[") else { return text }
        let fences = text.split(separator: "\n").filter { $0.drop(while: { $0 == " " }).hasPrefix("```") }
        guard fences.count.isMultiple(of: 2) else { return text }
        if opener > line.startIndex, text[text.index(before: opener)] == "!" {
            return String(text[..<text.index(before: opener)])
        }
        return String(text[..<opener]) + text[text.index(after: opener)..<address.lowerBound]
    }

    // MARK: - Trailing-structure hiding

    private static func hideActiveTrailingDeferredBlock(in text: String) -> String {
        guard !text.isEmpty else { return text }
        if let range = activeTrailingDeferredFence(in: text) {
            return String(text[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let range = activeTrailingMathBlock(in: text) {
            return String(text[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if let range = activeTrailingImageMarkdown(in: text) {
            return String(text[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return text
    }

    /// Hide a still-streaming trailing `![alt](url` until its closing `)` arrives,
    /// so the long file:// URL never shows as raw text before it parses to an image.
    private static func activeTrailingImageMarkdown(in text: String) -> Range<String.Index>? {
        // Only the trailing line is a live image-in-progress — a literal "a![ and
        // more text here." earlier in the answer must not blank everything after
        // it.
        let lineStart = text.range(of: "\n", options: .backwards)?.upperBound ?? text.startIndex
        let line = text[lineStart...]
        guard let opener = line.range(of: "!["),
              // The hider's job is the URL phase: `](` present but the closing
              // `)` not yet arrived. Before `](` (alt typing, or prose that
              // merely contains `![`) there is nothing to hide — the atomic
              // reveal paints the complete image in one frame anyway.
              let closeAlt = line[opener.upperBound...].range(of: "](") else { return nil }
        if line[opener.upperBound...][closeAlt.upperBound...].contains(")") {
            return nil // Complete image — nothing in progress.
        }
        // `line` shares text's index space, so opener.lowerBound is valid on text.
        return opener.lowerBound..<text.endIndex
    }

    // Compiled once: the stream preparer runs this on every update.
    private static let deferredFenceOpenerRegex = try? NSRegularExpression(
        pattern: #"(?i)```(?:mermaid|html|htm)"#
    )
    private static let fenceCloserRegex = try? NSRegularExpression(pattern: "```")

    private static func activeTrailingDeferredFence(in text: String) -> Range<String.Index>? {
        // Case-insensitive match ON the original string — a String.Index taken
        // from a lowercased() copy is not portable: mappings like "İ" → "i̇"
        // change the UTF-8 layout, and reusing that index on `text` slices the
        // wrong range or traps on the invalid index.
        guard let regex = deferredFenceOpenerRegex else { return nil }
        let ns = text as NSString
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
        guard let opener = matches.last,
              let openerStart = Range(opener.range, in: text)?.lowerBound else { return nil }
        // A closing fence after the opener means the block is complete — nothing to hide.
        let afterRange = NSRange(
            location: opener.range.location + opener.range.length,
            length: ns.length - opener.range.location - opener.range.length
        )
        let hasClosing = fenceCloserRegex?.firstMatch(in: text, range: afterRange) != nil
        guard !hasClosing else { return nil }
        return openerStart..<text.endIndex
    }

    private static func activeTrailingMathBlock(in text: String) -> Range<String.Index>? {
        guard let opener = text.range(of: "$$", options: .backwards) else { return nil }
        let beforeOpener = text[..<opener.lowerBound]
        let delimiterCount = beforeOpener.components(separatedBy: "$$").count - 1
        guard delimiterCount.isMultiple(of: 2) else { return nil }
        return opener.lowerBound..<text.endIndex
    }

    private static func hideActiveTrailingTable(in text: String) -> String {
        guard let range = activeTrailingTableRange(in: text) else { return text }
        return String(text[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Walks up from the end, line by line: only the trailing table's lines are looked at,
    /// never the whole answer (this runs on every streamed update).
    private static func activeTrailingTableRange(in text: String) -> Range<String.Index>? {
        func line(endingAt end: String.Index) -> Range<String.Index> {
            let start = text[..<end].lastIndex(where: \.isNewline).map { text.index(after: $0) } ?? text.startIndex
            return start..<end
        }
        func isTableLine(_ line: Substring) -> Bool {
            let value = String(line)
            return MarkdownText.isMarkdownTableRow(value) || MarkdownText.isMarkdownTableSeparatorRow(value)
        }

        var current = line(endingAt: text.endIndex)
        while text[current].allSatisfy(\.isWhitespace) {
            guard current.lowerBound > text.startIndex else { return nil }
            current = line(endingAt: text.index(before: current.lowerBound))
        }
        guard isTableLine(text[current]) else { return nil }

        var tableLines = [String(text[current])]
        var first = current.lowerBound
        while first > text.startIndex {
            let previous = line(endingAt: text.index(before: first))
            guard isTableLine(text[previous]) else { break }
            tableLines.append(String(text[previous]))
            first = previous.lowerBound
        }
        guard MarkdownText.isMarkdownTableBlock(tableLines.reversed()) else { return nil }
        return first..<text.endIndex
    }
}
