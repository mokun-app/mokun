// MarkdownParser.swift
// The block model of a chat answer and its parser. `MarkdownParseMemo` is the one owner of
// "text in, blocks out" for a view: the same text is never parsed twice, and a streaming
// answer re-parses only from the start of its last block.

import MokunGUIKit
import Foundation

struct MarkdownListItem: Equatable {
    /// 0 for a top-level item, one more per level of indentation.
    let depth: Int
    /// The source number of an ordered item; nil for a bullet.
    let number: Int?
    /// The item's text; continuation lines are joined with newlines.
    let text: String
}

enum MarkdownBlock: Equatable {
    case heading(level: Int, text: String)
    case prose(String)
    case list([MarkdownListItem])
    case code(lang: String, code: String)
    case mermaid(String)
    case math(String)
    case blockquote(String)
    case rule
    case table(headers: [String], rows: [[String]])
    /// `![alt](url)`: its own block, split out of the paragraph around it.
    case image(alt: String, url: String)
}

/// Blocks plus the line each one starts at, so a later parse can resume from the last block.
struct MarkdownParsed: Equatable {
    var blocks: [MarkdownBlock] = []
    var startLines: [Int] = []
}

/// Holds the last parse of one view's text. A class on purpose: reading it from `body` must not
/// invalidate the view. One entry, so it is bounded by construction.
@MainActor
final class MarkdownParseMemo {
    private var normalized = ""
    private var parsed = MarkdownParsed()
    private(set) var fullParses = 0

    func blocks(for text: String) -> [MarkdownBlock] {
        let next = MarkdownParser.normalize(text)
        if next == normalized { return parsed.blocks }
        let nextLines = next.components(separatedBy: "\n")
        // A grown tail can change kind and join the block before it (a paragraph "2" becoming item 2 of
        // the list above), so the re-parse starts one block earlier than the last.
        var kept = max(0, parsed.blocks.count - 2)
        // The text and images of one paragraph start on one line and are only re-parsed together.
        while kept > 0, parsed.startLines[kept - 1] == parsed.startLines[kept] { kept -= 1 }
        if !normalized.isEmpty, next.hasPrefix(normalized), parsed.startLines.indices.contains(kept),
           parsed.startLines[kept] < nextLines.count {
            let resume = parsed.startLines[kept]
            var tail = MarkdownParser.parseLines(nextLines[resume...])
            tail.startLines = tail.startLines.map { $0 + resume }
            parsed = MarkdownParsed(
                blocks: Array(parsed.blocks.prefix(kept)) + tail.blocks,
                startLines: Array(parsed.startLines.prefix(kept)) + tail.startLines
            )
        } else {
            fullParses += 1
            parsed = MarkdownParser.parseLines(nextLines[...])
        }
        normalized = next
        return parsed.blocks
    }
}

enum MarkdownParser {
    static func normalize(_ input: String) -> String {
        input.replacingOccurrences(of: "\r\n", with: "\n")
    }

    static func parse(_ input: String) -> [MarkdownBlock] {
        parseLines(normalize(input).components(separatedBy: "\n")[...]).blocks
    }

    static func parseLines(_ lines: ArraySlice<String>) -> MarkdownParsed {
        let lines = Array(lines)
        var out = MarkdownParsed()
        var i = 0
        var proseBuffer: [String] = []
        var proseStart = 0

        func flushProse() {
            let joined = proseBuffer.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            for segment in MarkdownProseMedia.split(joined) {
                switch segment {
                case .text(let text):
                    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !trimmed.isEmpty else { continue }
                    out.blocks.append(.prose(trimmed))
                case .image(let alt, let url):
                    out.blocks.append(.image(alt: alt, url: url))
                }
                out.startLines.append(proseStart)
            }
            proseBuffer.removeAll()
        }

        while i < lines.count {
            let iterationStart = i
            defer {
                while out.startLines.count < out.blocks.count { out.startLines.append(iterationStart) }
            }
            let line = lines[i]
            let trimmed = line.trimmingCharacters(in: .whitespaces)

            if trimmed.hasPrefix("```") {
                flushProse()
                out.blocks.append(fence(lines, &i, opening: trimmed))
                continue
            }

            if trimmed.hasPrefix("$$") {
                flushProse()
                out.blocks.append(displayMath(lines, &i, opening: trimmed))
                continue
            }

            if trimmed == "---" || trimmed == "***" || trimmed == "___" {
                flushProse(); out.blocks.append(.rule); i += 1; continue
            }

            if let h = headingMatch(trimmed) {
                flushProse(); out.blocks.append(.heading(level: h.0, text: h.1)); i += 1; continue
            }

            if trimmed.contains("|"), i + 1 < lines.count,
               isTableSeparator(lines[i + 1].trimmingCharacters(in: .whitespaces)) {
                flushProse()
                out.blocks.append(table(lines, &i, header: trimmed))
                continue
            }

            if listMarker(trimmed) != nil {
                flushProse()
                out.blocks.append(list(lines, &i))
                continue
            }

            if trimmed.hasPrefix(">") {
                flushProse()
                var quote: [String] = []
                while i < lines.count, lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(">") {
                    let q = lines[i].trimmingCharacters(in: .whitespaces)
                    quote.append(String(q.dropFirst()).trimmingCharacters(in: .whitespaces))
                    i += 1
                }
                out.blocks.append(.blockquote(quote.joined(separator: "\n")))
                continue
            }

            if trimmed.isEmpty {
                flushProse(); i += 1; continue
            }

            if proseBuffer.isEmpty { proseStart = i }
            proseBuffer.append(line)
            i += 1
        }
        flushProse()
        return out
    }

    // MARK: - Blocks

    /// A fence that never closed is still being streamed: it shows as code until the closing
    /// fence arrives, so a diagram or formula is rendered once, from its final source.
    private static func fence(_ lines: [String], _ i: inout Int, opening: String) -> MarkdownBlock {
        // A fence of four or more backticks holds shorter ones: only a run at least as long closes it.
        let marker = String(opening.prefix(while: { $0 == "`" }))
        let lang = String(opening.dropFirst(marker.count)).trimmingCharacters(in: .whitespaces).lowercased()
        var code: [String] = []
        i += 1
        while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasPrefix(marker) {
            code.append(lines[i]); i += 1
        }
        let closed = i < lines.count
        i += 1
        let body = code.joined(separator: "\n")
        guard closed else { return .code(lang: lang, code: body) }
        if lang == "mermaid" { return .mermaid(body) }
        if lang == "math" || lang == "latex" || lang == "tex" { return .math(body) }
        return .code(lang: lang, code: body)
    }

    /// `$$ … $$`, on one line or several.
    private static func displayMath(_ lines: [String], _ i: inout Int, opening: String) -> MarkdownBlock {
        let firstInline = opening.dropFirst(2)
        if firstInline.hasSuffix("$$") && firstInline.count >= 2 {
            i += 1
            return .math(String(firstInline.dropLast(2)).trimmingCharacters(in: .whitespaces))
        }
        var math: [String] = firstInline.isEmpty ? [] : [String(firstInline)]
        i += 1
        while i < lines.count, !lines[i].trimmingCharacters(in: .whitespaces).hasSuffix("$$") {
            math.append(lines[i]); i += 1
        }
        guard i < lines.count else {
            return .code(lang: "", code: (["$$"] + math).joined(separator: "\n"))
        }
        let last = lines[i].trimmingCharacters(in: .whitespaces)
        let rest = String(last.dropLast(2))
        if !rest.isEmpty { math.append(rest) }
        i += 1
        return .math(math.joined(separator: "\n").trimmingCharacters(in: .whitespaces))
    }

    private static func table(_ lines: [String], _ i: inout Int, header: String) -> MarkdownBlock {
        var rows: [[String]] = []
        i += 2
        while i < lines.count, lines[i].contains("|"), !lines[i].trimmingCharacters(in: .whitespaces).isEmpty {
            rows.append(splitTableRow(lines[i].trimmingCharacters(in: .whitespaces)))
            i += 1
        }
        return .table(headers: splitTableRow(header), rows: rows)
    }

    /// Consecutive items, nested by indentation; an indented line under an item continues it.
    private static func list(_ lines: [String], _ i: inout Int) -> MarkdownBlock {
        var items: [MarkdownListItem] = []
        var indents: [Int] = []
        while i < lines.count {
            let raw = lines[i]
            let trimmed = raw.trimmingCharacters(in: .whitespaces)
            if let marker = listMarker(trimmed) {
                let width = indentWidth(raw)
                while let top = indents.last, top > width { indents.removeLast() }
                if indents.last != width { indents.append(width) }
                items.append(MarkdownListItem(depth: indents.count - 1, number: marker.number, text: marker.text))
            } else if let last = items.last, !trimmed.isEmpty, indentWidth(raw) >= 2,
                      !trimmed.hasPrefix("```"), !trimmed.hasPrefix("$$") {
                items[items.count - 1] = MarkdownListItem(depth: last.depth, number: last.number, text: last.text + "\n" + trimmed)
            } else {
                break
            }
            i += 1
        }
        return .list(items)
    }

    // MARK: - Lines

    /// Columns of leading whitespace; a tab counts as four.
    static func indentWidth(_ line: String) -> Int {
        var width = 0
        for ch in line {
            if ch == " " { width += 1 } else if ch == "\t" { width += 4 } else { break }
        }
        return width
    }

    private static func headingMatch(_ line: String) -> (Int, String)? {
        guard line.hasPrefix("#") else { return nil }
        var level = 0
        for ch in line { if ch == "#" { level += 1 } else { break } }
        guard level >= 1, level <= 6, line.count > level,
              line[line.index(line.startIndex, offsetBy: level)] == " " else { return nil }
        let text = String(line.dropFirst(level)).trimmingCharacters(in: .whitespaces)
        return (level, text)
    }

    /// A bullet (`- `, `* `, `+ `) or ordered (`1. `, `1) `) item start, from an already trimmed line.
    private static func listMarker(_ line: String) -> (number: Int?, text: String)? {
        if line.hasPrefix("- ") || line.hasPrefix("* ") || line.hasPrefix("+ ") {
            return (nil, String(line.dropFirst(2)).trimmingCharacters(in: .whitespaces))
        }
        var digits = ""
        for ch in line { if ch.isASCII, ch.isNumber { digits.append(ch) } else { break } }
        guard !digits.isEmpty, let n = Int(digits) else { return nil }
        let rest = line.dropFirst(digits.count)
        guard rest.hasPrefix(". ") || rest.hasPrefix(") ") else { return nil }
        return (n, String(rest.dropFirst(2)).trimmingCharacters(in: .whitespaces))
    }

    private static func isTableSeparator(_ line: String) -> Bool {
        guard line.contains("-"), line.contains("|") || line.hasPrefix("-") else { return false }
        let cleaned = line.replacingOccurrences(of: " ", with: "")
        return cleaned.allSatisfy { $0 == "-" || $0 == "|" || $0 == ":" } && cleaned.contains("-")
    }

    private static func splitTableRow(_ line: String) -> [String] {
        var s = line
        if s.hasPrefix("|") { s.removeFirst() }
        if s.hasSuffix("|") { s.removeLast() }
        return s.components(separatedBy: "|").map { $0.trimmingCharacters(in: .whitespaces) }
    }
}
