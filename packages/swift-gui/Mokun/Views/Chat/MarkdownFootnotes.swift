// Chat/MarkdownFootnotes.swift
// Footnote extraction for MarkdownText.parseBlocks: `[^id]: text` definitions
// become a trailing footnotes block, references become superscripts. Fenced
// code (CommonMark ``` / ~~~ fences) is never scanned — a consent question's
// command must stay inside the code block the user reads.

import Foundation

extension MarkdownText {
    // Compiled once: parse runs per streamed block, and a 100k-char thought used
    // to compile this pattern once per line.
    private nonisolated static let footnoteDefinitionRegex = try? NSRegularExpression(
        pattern: #"^\[\^([^\]]+)\]:\s*(.+)$"#
    )

    nonisolated static func extractFootnotes(from input: String) -> (body: String, footnotes: [Footnote]) {
        guard input.contains("[^") else { return (input, []) }
        let lines = input.components(separatedBy: "\n")
        var bodyLines: [(text: String, inFence: Bool)] = []
        var definitions: [(id: String, text: String)] = []
        var seenIDs = Set<String>()

        var index = 0
        while index < lines.count {
            let line = lines[index]
            // A `[^x]:` line inside a fenced block is code, not a definition —
            // lifting it out moved command text out of the block the user reads.
            if let fence = fenceRun(in: line, maxIndent: fenceIndentLimit),
               !(fence.marker == "`" && fence.info.contains("`")) {
                let close = closingFenceIndex(lines: lines, after: index, open: (fence.marker, fence.length))
                    ?? (lines.count - 1)
                for fenced in lines[index...close] { bodyLines.append((fenced, true)) }
                index = close + 1
                continue
            }
            // A repeated label stays body text: the footnote list is keyed by id.
            if line.hasPrefix("[^"), let match = firstRegexMatch(footnoteDefinitionRegex, in: line),
               seenIDs.insert(match[1]).inserted {
                definitions.append((match[1], match[2]))
            } else {
                bodyLines.append((line, false))
            }
            index += 1
        }

        guard !definitions.isEmpty else {
            return (input, [])
        }

        let footnotes = definitions.enumerated().map { index, item in
            Footnote(id: item.id, number: index + 1, text: item.text)
        }
        let body = bodyLines.map { line in
            line.inFence ? line.text : replaceFootnotesOutsideInlineCode(line.text, footnotes: footnotes)
        }.joined(separator: "\n")
        return (body, footnotes)
    }

    /// CommonMark fence line: ≤ 3 spaces of indent, then a run of ≥ 3 backticks
    /// or tildes. `isBare` = nothing but whitespace after the run (closer shape).
    nonisolated static func fenceRun(in line: String, maxIndent: Int = 3) -> (marker: Character, length: Int, info: Substring, isBare: Bool)? {
        var index = line.startIndex
        var indent = 0
        while index < line.endIndex, line[index] == " " {
            indent += 1
            if indent > maxIndent { return nil }
            index = line.index(after: index)
        }
        guard index < line.endIndex else { return nil }
        let marker = line[index]
        guard marker == "`" || marker == "~" else { return nil }
        var length = 0
        while index < line.endIndex, line[index] == marker {
            length += 1
            index = line.index(after: index)
        }
        guard length >= 3 else { return nil }
        let info = line[index...]
        return (marker, length, info, info.allSatisfy(\.isWhitespace))
    }

    private nonisolated static func replaceFootnotesOutsideInlineCode(_ segment: String, footnotes: [Footnote]) -> String {
        let parts = segment.components(separatedBy: "`")
        var output = ""
        for (index, part) in parts.enumerated() {
            var chunk = part
            if index % 2 == 0 {
                for footnote in footnotes {
                    chunk = chunk.replacingOccurrences(
                        of: "[^\(footnote.id)]",
                        with: superscriptNumber(footnote.number)
                    )
                }
            }
            output += chunk
            if index < parts.count - 1 {
                output += "`"
            }
        }
        return output
    }

    private nonisolated static func firstRegexMatch(_ regex: NSRegularExpression?, in text: String) -> [String]? {
        guard let regex else { return nil }
        let ns = text as NSString
        guard let match = regex.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) else {
            return nil
        }
        return (0..<match.numberOfRanges).map { idx in
            let range = match.range(at: idx)
            guard range.location != NSNotFound else { return "" }
            return ns.substring(with: range)
        }
    }

    private nonisolated static func superscriptNumber(_ number: Int) -> String {
        let map: [Character: Character] = [
            "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴",
            "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹"
        ]
        return String(String(number).map { map[$0] ?? $0 })
    }
}
