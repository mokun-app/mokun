// Chat/ChatRichCopy.swift
// Rich-copy plane for assistant messages.
//
// One owner for message-copy fidelity: the pasteboard is written with
// `public.html` declared first (richest type) and the plain string as the
// universal fallback, so rich targets (Mail, Notes, Slack, Word) receive
// formatted output the way Claude/ChatGPT copy does while plain targets keep
// the markdown source. View code must not hand-roll NSPasteboard calls for
// message copy — extend this plane.
//
// The HTML serializer consumes the SAME parsed block tree the chat renderer
// uses (`MarkdownText.parseBlocksCached`) — no second markdown parser.
// Styling is light-neutral inline CSS (no <style> block, no theme colors):
// the recipient owns its background, so a styled fragment must stay readable
// in both light and dark surfaces.

import AppKit
import Foundation

enum ChatRichCopy {
    struct Item: Sendable {
        /// Styled HTML fragment; nil degrades the write to plain text only.
        let html: String?
        let plainText: String
    }

    // MARK: - Entry points

    /// Copy with formatting intact (rich HTML + plain fallback).
    @MainActor
    static func copyMessage(markdown: String, citations: [MessageCitation]) {
        copy(item: build(markdown: markdown, citations: citations))
    }

    /// Explicit markdown-source copy ("Copy as Markdown").
    @MainActor
    static func copyMarkdown(markdown: String, citations: [MessageCitation]) {
        copy(item: Item(
            html: nil,
            plainText: ChatCitationFormatter.plainText(from: markdown, citations: citations)
        ))
    }

    /// Single pasteboard writer — richest type first, plain string always set.
    @MainActor
    static func copy(item: Item) {
        let pasteboard = NSPasteboard.general
        let htmlData = item.html?.data(using: .utf8)
        var types: [NSPasteboard.PasteboardType] = [.string]
        if htmlData != nil { types.insert(.html, at: 0) }
        pasteboard.declareTypes(types, owner: nil)
        if let htmlData { pasteboard.setData(htmlData, forType: .html) }
        pasteboard.setString(item.plainText, forType: .string)
    }

    /// Pure builder — parses with the renderer's block parser, serializes to
    /// styled HTML, and derives the plain fallback via the citation formatter.
    /// BOTH channels share the tool-markup-cleaned source: plain targets must
    /// not paste the `<tool_call>` noise the rich channel just removed.
    static func build(markdown: String, citations: [MessageCitation]) -> Item {
        let cleaned = stripXmlToolMarkup(markdown)
        let blocks = MarkdownText.parseBlocksCached(cleaned)
        return Item(
            html: documentHTML(from: blocks),
            plainText: ChatCitationFormatter.plainText(from: cleaned, citations: citations)
        )
    }

    // MARK: - HTML serialization (block tree → styled fragment)

    private static func documentHTML(from blocks: [MarkdownText.Block]) -> String {
        let body = blocks.map(blockHTML).joined(separator: "\n")
        return "<div style=\"font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,sans-serif;font-size:14px;line-height:1.5;\">\(body)</div>"
    }

    private static func blockHTML(_ block: MarkdownText.Block) -> String {
        switch block {
        case .prose(let text):
            return "<p style=\"margin:0 0 0.6em 0;\">\(inlineHTML(text))</p>"
        case .code(let lang, let code):
            return codeBlockHTML(code, language: lang)
        case .mermaid(let code):
            return codeBlockHTML(code, language: "mermaid")
        case .math(let expression):
            return codeBlockHTML(expression, language: "math")
        case .image(let alt, let url):
            return "<img src=\"\(escapeAttribute(url))\" alt=\"\(escapeAttribute(alt))\" style=\"max-width:100%;border-radius:6px;\">"
        case .html(let raw):
            // Model-supplied markup never reaches the pasteboard as live HTML.
            return codeBlockHTML(raw, language: "html")
        case .details(let summary, let blocks):
            let inner = blocks.map(blockHTML).joined(separator: "\n")
            return "<details open style=\"margin:0 0 0.6em 0;\"><summary style=\"font-weight:600;\">\(inlineHTML(summary))</summary>\(inner)</details>"
        case .heading(let level, let text):
            return headingHTML(level: level, text: text)
        case .rule:
            return "<hr style=\"border:none;border-top:1px solid #d8d3c8;margin:0.8em 0;\">"
        case .bulletList(let items):
            return listHTML(items: items, ordered: false, start: 1)
        case .numberedList(let items):
            let start = items.first?.0 ?? 1
            return listHTML(items: items.map(\.1), ordered: true, start: start)
        case .table(let headers, let alignments, let rows):
            return tableHTML(headers: headers, alignments: alignments, rows: rows)
        case .blockquote(let inner):
            let body = inner.map(blockHTML).joined(separator: "\n")
            return "<blockquote style=\"margin:0 0 0.6em 0;padding:0.1em 0 0.1em 0.9em;border-left:3px solid #d8d3c8;\">\(body)</blockquote>"
        case .footnotes(let notes):
            let lines = notes.map { note in
                "<div style=\"font-size:0.85em;color:#6b6558;margin:0.15em 0;\"><sup>\(note.number)</sup> \(inlineHTML(note.text))</div>"
            }.joined(separator: "\n")
            return "<div style=\"margin-top:0.8em;\">\(lines)</div>"
        }
    }

    private static func headingHTML(level: Int, text: String) -> String {
        let clamped = max(1, min(6, level))
        let sizes: [Double] = [1.4, 1.25, 1.1, 1.0, 0.95, 0.9]
        let size = sizes[clamped - 1]
        return "<h\(clamped) style=\"font-size:\(size)em;font-weight:600;margin:0.8em 0 0.4em 0;\">\(inlineHTML(text))</h\(clamped)>"
    }

    private static func codeBlockHTML(_ code: String, language: String) -> String {
        // The block parser keeps the trailing newline before the closing fence;
        // the renderer trims it (trimmedCode) — copy must match the visible code.
        let trimmed = code.trimmingCharacters(in: .init(charactersIn: "\n"))
        let label = language.isEmpty ? "" : "<div style=\"font-family:ui-monospace,Menlo,monospace;font-size:0.75em;color:#8a8478;margin-bottom:4px;\">\(escapeHTML(language))</div>"
        return "<div style=\"background:#f6f4ec;border:1px solid #e2ddd0;border-radius:8px;padding:10px 12px;margin:0 0 0.6em 0;\">\(label)<pre style=\"margin:0;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Menlo,monospace;font-size:0.85em;color:#33302a;\"><code>\(escapeHTML(trimmed))</code></pre></div>"
    }

    private static func listHTML(items: [MarkdownText.ListItem], ordered: Bool, start: Int) -> String {
        let tag = ordered ? "ol" : "ul"
        let startAttr = ordered && start != 1 ? " start=\"\(start)\"" : ""
        let rows = items.map(listItemHTML).joined()
        return "<\(tag)\(startAttr) style=\"margin:0 0 0.6em 0;padding-left:1.4em;\">\(rows)</\(tag)>"
    }

    private static func listItemHTML(_ item: MarkdownText.ListItem) -> String {
        var content = inlineHTML(item.text)
        if item.kind == .taskChecked {
            content = "☑ <s style=\"color:#8a8478;\">\(content)</s>"
        } else if item.kind == .taskUnchecked {
            content = "☐ \(content)"
        }
        var html = "<li style=\"margin:0.2em 0;\">\(content)"
        if !item.children.isEmpty {
            let first = item.children[0].number
            html += listHTML(items: item.children, ordered: first != nil, start: first ?? 1)
        }
        return html + "</li>"
    }

    private static func tableHTML(
        headers: [String],
        alignments: [MarkdownText.TableAlignment],
        rows: [[String]]
    ) -> String {
        func alignStyle(_ column: Int) -> String {
            guard column < alignments.count else { return "" }
            switch alignments[column] {
            case .center: return "text-align:center;"
            case .trailing: return "text-align:right;"
            case .leading: return ""
            }
        }
        let border = "border:1px solid #d8d3c8;padding:5px 10px;"
        var html = "<table style=\"border-collapse:collapse;margin:0 0 0.8em 0;font-size:0.95em;\">"
        html += "<thead><tr>"
        for (index, header) in headers.enumerated() {
            html += "<th style=\"\(border)background:#f2efe6;font-weight:600;\(alignStyle(index))\">\(inlineHTML(header))</th>"
        }
        html += "</tr></thead><tbody>"
        for row in rows {
            html += "<tr>"
            for (index, cell) in row.enumerated() {
                html += "<td style=\"\(border)\(alignStyle(index))\">\(inlineHTML(cell))</td>"
            }
            html += "</tr>"
        }
        return html + "</tbody></table>"
    }

    // MARK: - Inline serialization

    /// Inline markdown → HTML. Pure delegation — inline code spans are stashed
    /// inside `richTextHTML` (before the styling passes) so emphasis runs that
    /// *contain* a code span — `*load the \`config\` file*` — still see their
    /// balanced delimiters: splitting on the backtick would break those runs
    /// and the asterisks reach the pasteboard as literal text.
    private static func inlineHTML(_ text: String) -> String {
        richTextHTML(text)
    }

    private static func codeSpanHTML(_ code: String) -> String {
        "<code style=\"font-family:ui-monospace,Menlo,monospace;background:rgba(135,131,120,0.15);border-radius:4px;padding:0.1em 0.35em;font-size:0.9em;color:#33302a;\">\(escapeHTML(code))</code>"
    }

    /// Rich inline styling with inline code spans and link/image URLs protected
    /// from later bold, italic, and strikethrough passes (underscores inside
    /// URLs would otherwise be misread as emphasis).
    private static func richTextHTML(_ segment: String) -> String {
        guard !segment.isEmpty else { return "" }
        var stashed: [String] = []
        let open = "\u{E700}", close = "\u{E701}"

        let markerPattern = "\(open)(\\d+)\(close)"
        // A marker is resolved against the stash it names; a bad index (the
        // marker sequence typed verbatim in user text) degrades to nothing.
        func restore(_ text: String) -> String {
            replacingMatches(in: text, pattern: markerPattern) { groups in
                let index = Int(groups[1]) ?? -1
                guard index >= 0, index < stashed.count else { return "" }
                return stashed[index]
            }
        }
        // Rendered pieces are restored before they are stashed themselves, so a
        // link whose text holds a code span never carries a nested marker.
        func stash(_ rendered: String) -> String {
            stashed.append(restore(rendered))
            return "\(open)\(stashed.count - 1)\(close)"
        }

        // Inline code spans FIRST, stashed on the RAW segment (no escaping yet):
        // splitting the text on backticks here would break emphasis runs
        // containing a code span, so `*load the \`config\` file*` would keep
        // its literal asterisks in the copy.
        var html = replacingMatches(in: segment, pattern: #"`([^`]+)`"#) { groups in
            stash(codeSpanHTML(groups[1]))
        }
        html = escapeHTML(html)

        // Images before links — `![alt](url)` shares the link shape.
        html = replacingMatches(in: html, pattern: #"!\[([^\]]*)\]\((&lt;)?([^)\s]+?)(&gt;)?\)"#) { groups in
            stash("<img src=\"\(groups[3])\" alt=\"\(groups[1])\" style=\"max-width:100%;border-radius:6px;\">")
        }
        // Links — both `[t](u)` and the citation form `[t](<u>)`. The link text
        // comes from ALREADY-escaped html (see above); escaping it a second
        // time produced "Tom &amp;amp; Jerry" in every rich target.
        html = replacingMatches(in: html, pattern: #"\[([^\]]+)\]\((&lt;)?([^)\s]+?)(&gt;)?\)"#) { groups in
            guard isCopyableLinkTarget(groups[3]) else { return stash(inlineStyling(groups[1])) }
            return stash("<a href=\"\(groups[3])\">\(inlineStyling(groups[1]))</a>")
        }
        // Bare autolinks `<https://…>`.
        html = replacingMatches(in: html, pattern: #"&lt;(https?://[^&\s]+)&gt;"#) { groups in
            stash("<a href=\"\(groups[1])\">\(groups[1])</a>")
        }
        html = inlineStyling(html)
        html = restore(html)
        return html.replacingOccurrences(of: "\n", with: "<br>")
    }

    private static func inlineStyling(_ html: String) -> String {
        var out = html
        for (regex, template) in stylingRules {
            out = regex.stringByReplacingMatches(
                in: out,
                range: NSRange(location: 0, length: (out as NSString).length),
                withTemplate: template
            )
        }
        return out
    }

    private static let stylingRules: [(NSRegularExpression, String)] = [
        (#"\*\*([^*]+)\*\*"#, "<strong>$1</strong>"),
        (#"__([^_]+)__"#, "<strong>$1</strong>"),
        (#"(?<!\*)\*([^*\n]+)\*(?!\*)"#, "<em>$1</em>"),
        (#"(?<![\w\\])_([^_\n]+)_(?!\w)"#, "<em>$1</em>"),
        (#"~~([^~\n]+)~~"#, "<s>$1</s>"),
    ].compactMap { pattern, template in
        (try? NSRegularExpression(pattern: pattern)).map { ($0, template) }
    }

    private static let compiledPatterns = CompiledPatternCache()

    /// Regex replace with a closure — ICU replacement templates cannot look
    /// values up dynamically, which the stash/restore passes need.
    private static func replacingMatches(
        in text: String,
        pattern: String,
        transform: ([String]) -> String
    ) -> String {
        guard let regex = compiledPatterns.regex(for: pattern) else { return text }
        let ns = text as NSString
        let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return text }
        var output = ""
        var cursor = 0
        for match in matches {
            output += ns.substring(with: NSRange(location: cursor, length: match.range.location - cursor))
            let groups = (0..<match.numberOfRanges).map { index -> String in
                let range = match.range(at: index)
                guard range.location != NSNotFound else { return "" }
                return ns.substring(with: range)
            }
            output += transform(groups)
            cursor = match.range.location + match.range.length
        }
        return output + ns.substring(from: cursor)
    }

    private static func escapeHTML(_ text: String) -> String {
        text
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
            .replacingOccurrences(of: "\"", with: "&quot;")
    }

    /// Web and mail targets only: `javascript:` and friends would paste as live links.
    static func isCopyableLinkTarget(_ target: String) -> Bool {
        let lower = target.lowercased()
        return ["http://", "https://", "mailto:"].contains { lower.hasPrefix($0) }
    }

    private static func escapeAttribute(_ text: String) -> String {
        escapeHTML(text)
    }
}

/// Patterns the rich-copy serializer builds from literals are compiled once.
private final class CompiledPatternCache: @unchecked Sendable {
    private let lock = NSLock()
    private var compiled: [String: NSRegularExpression] = [:]

    func regex(for pattern: String) -> NSRegularExpression? {
        lock.lock()
        defer { lock.unlock() }
        if let hit = compiled[pattern] { return hit }
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        compiled[pattern] = regex
        return regex
    }
}
