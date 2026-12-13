// Chat/MarkdownParser.swift
// Block-level markdown parsing logic extracted from MarkdownRenderer.swift.
// Pure static parsing functions on MarkdownText — no view code here.

import MokunGUIKit
import Foundation

extension MarkdownText {
    // MARK: Top-level parser — splits on line-anchored fences first, then handles block markdown

    /// CRLF and lone CR are line breaks like LF; every later stage splits on "\n".
    nonisolated static func normalizeLineEndings(_ input: String) -> String {
        guard input.utf8.contains(13) else { return input }
        return input
            .replacingOccurrences(of: "\r\n", with: "\n")
            .replacingOccurrences(of: "\r", with: "\n")
    }

    /// Widest fence indent either scanner accepts; list-nested fences sit deeper
    /// than CommonMark's 3 spaces in model output.
    nonisolated static let fenceIndentLimit = 12

    /// Index of the line closing the fence opened at `openLine`, or nil when it
    /// never closes. Shared by the block parser and footnote extraction.
    nonisolated static func closingFenceIndex(
        lines: [String],
        after openLine: Int,
        open: (marker: Character, length: Int)
    ) -> Int? {
        var index = openLine + 1
        while index < lines.count {
            if let fence = fenceRun(in: lines[index], maxIndent: fenceIndentLimit),
               fence.marker == open.marker, fence.length >= open.length, fence.isBare {
                return index
            }
            index += 1
        }
        return nil
    }

    nonisolated static func parseBlocks(_ input: String) -> [Block] {
        let extracted = extractFootnotes(from: normalizeLineEndings(input))
        var result: [Block] = []
        let lines = extracted.body.components(separatedBy: "\n")
        var pending: [String] = []

        func flushPending() {
            let text = pending.joined(separator: "\n")
            pending = []
            if !text.isEmpty { result.append(contentsOf: parseProseBlocks(text)) }
        }

        var index = 0
        while index < lines.count {
            let line = lines[index]
            guard let open = fenceRun(in: line, maxIndent: fenceIndentLimit),
                  !(open.marker == "`" && open.info.contains("`")) else {
                pending.append(line)
                index += 1
                continue
            }
            guard let close = closingFenceIndex(lines: lines, after: index, open: (open.marker, open.length)) else {
                flushPending()
                result.append(.prose(lines[index...].joined(separator: "\n")))
                index = lines.count
                break
            }
            flushPending()
            let lang = open.info.trimmingCharacters(in: .whitespaces)
            let codeContent = lines[(index + 1)..<close].map { $0 + "\n" }.joined()
            switch lang.lowercased() {
            case "mermaid":
                result.append(.mermaid(codeContent))
            case "html", "htm":
                result.append(.html(codeContent))
            default:
                result.append(.code(lang: lang, code: codeContent))
            }
            index = close + 1
        }
        flushPending()
        if !extracted.footnotes.isEmpty {
            result.append(.footnotes(extracted.footnotes))
        }
        return result.isEmpty ? [.prose(input)] : result
    }

    private final class MutableListNode {
        var kind: ListItem.Kind
        var text: String
        let number: Int?
        var children: [MutableListNode] = []

        init(kind: ListItem.Kind, text: String, number: Int? = nil) {
            self.kind = kind
            self.text = text
            self.number = number
        }

        func frozen() -> ListItem {
            ListItem(kind: kind, text: text, number: number, children: children.map { $0.frozen() })
        }
    }

    nonisolated static func buildListTree(_ flat: [(level: Int, item: ListItem)]) -> [ListItem] {
        let root = MutableListNode(kind: .plain, text: "")
        var stack: [(level: Int, node: MutableListNode)] = [(-1, root)]
        for entry in flat {
            while stack.count > 1, stack[stack.count - 1].level >= entry.level {
                stack.removeLast()
            }
            let node = MutableListNode(kind: entry.item.kind, text: entry.item.text, number: entry.item.number)
            stack[stack.count - 1].node.children.append(node)
            stack.append((entry.level, node))
        }
        return root.children.map { $0.frozen() }
    }

    nonisolated static func listMarkerMatch(_ line: String) -> (level: Int, content: String)? {
        var spaces = 0
        var remainder = Substring(line)
        while remainder.first == " " {
            spaces += 1
            remainder.removeFirst()
        }
        while remainder.first == "\t" {
            spaces += 4
            remainder.removeFirst()
        }
        let level = spaces / 2
        let trimmed = String(remainder).trimmingCharacters(in: .whitespaces)
        if trimmed.hasPrefix("- ") || trimmed.hasPrefix("* ") || trimmed.hasPrefix("+ ") {
            return (level, String(trimmed.dropFirst(2)))
        }
        if let numbered = numberedListPrefix(trimmed) {
            return (level, numbered.1)
        }
        return nil
    }

    // MARK: Prose parser — converts lines into heading/rule/list/prose/blockquote blocks

    nonisolated static func parseProseBlocks(_ text: String) -> [Block] {
        var blocks: [Block] = []
        let lines = text.components(separatedBy: "\n")
        var proseLines: [String] = []
        var bulletFlat: [(level: Int, item: ListItem)] = []
        var numberedFlat: [(level: Int, number: Int, item: ListItem)] = []
        var tableLines: [String]? = nil
        var mathLines: [String]? = nil
        var detailsLines: [String]? = nil
        var detailsDepth = 0
        var quoteLines: [String] = []

        func appendProseOrMedia(_ prose: String) {
            let trimmed = prose.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { return }
            for segment in MarkdownProseMedia.split(trimmed) {
                switch segment {
                case .text(let text):
                    let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !t.isEmpty {
                        if looksLikeHtmlBlock(t) {
                            blocks.append(.html(t))
                        } else {
                            blocks.append(.prose(t))
                        }
                    }
                case .image(let alt, let url):
                    blocks.append(.image(alt: alt, url: url))
                }
            }
        }

        func flushProse() {
            appendProseOrMedia(proseLines.joined(separator: "\n"))
            proseLines = []
        }
        func flushBullets() {
            if !bulletFlat.isEmpty {
                blocks.append(.bulletList(items: buildListTree(bulletFlat)))
                bulletFlat = []
            }
        }
        func flushNumbered() {
            if !numberedFlat.isEmpty {
                let tree = buildListTree(numberedFlat.map { ($0.level, $0.item) })
                let topNumbers = numberedFlat.filter { $0.level == 0 }.map(\.number)
                let items: [(Int, ListItem)] = tree.enumerated().map { index, item in
                    let number = index < topNumbers.count ? topNumbers[index] : index + 1
                    return (number, item)
                }
                blocks.append(.numberedList(items: items))
                numberedFlat = []
            }
        }
        func flushTable() {
            guard let tLines = tableLines, !tLines.isEmpty else { tableLines = nil; return }
            tableLines = nil
            guard tLines.count >= 2, isMarkdownTableSeparatorRow(tLines[1]) else {
                appendProseOrMedia(tLines.joined(separator: "\n"))
                return
            }
            // Row 0 is the header, row 1 the separator; later rows made only of
            // dashes, colons or empty cells are data.
            let headers = splitTableRow(tLines[0])
            let alignments = splitTableAlignments(tLines[1])
            let rows = tLines.dropFirst(2).map { splitTableRow($0) }
            let normalized = normalizeTable(headers: headers, rows: Array(rows))
            blocks.append(.table(headers: normalized.headers, alignments: alignments, rows: normalized.rows))
        }
        func flushMath() {
            guard let lines = mathLines else { return }
            mathLines = nil
            let math = lines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            if !math.isEmpty { blocks.append(.math(math)) }
        }
        func flushDetails() {
            guard let lines = detailsLines else { return }
            detailsLines = nil
            detailsDepth = 0
            let parsed = parseDetailsBlock(lines.joined(separator: "\n"))
            blocks.append(.details(summary: parsed.summary, blocks: parseProseBlocks(parsed.body)))
        }
        func flushQuote() {
            if !quoteLines.isEmpty {
                let inner = parseProseBlocks(quoteLines.joined(separator: "\n"))
                blocks.append(.blockquote(blocks: inner))
                quoteLines = []
            }
        }
        func isTableRow(_ line: String) -> Bool {
            isMarkdownTableRow(line)
        }
        func isSeparatorRow(_ line: String) -> Bool {
            isMarkdownTableSeparatorRow(line)
        }
        func makeListItem(_ text: String, number: Int? = nil) -> ListItem {
            let normalized = text.trimmingCharacters(in: .whitespaces)
            if normalized.hasPrefix("[ ]") || normalized.hasPrefix("[-]") {
                return ListItem(kind: .taskUnchecked, text: String(normalized.dropFirst(3)).trimmingCharacters(in: .whitespaces), number: number)
            }
            if normalized.hasPrefix("[x]") || normalized.hasPrefix("[X]") {
                return ListItem(kind: .taskChecked, text: String(normalized.dropFirst(3)).trimmingCharacters(in: .whitespaces), number: number)
            }
            return ListItem(kind: .plain, text: text, number: number)
        }
        // A wrapped line directly under a list item belongs to that item.
        func appendListContinuation(_ trimmed: String) -> Bool {
            func extended(_ item: ListItem) -> ListItem {
                ListItem(kind: item.kind, text: item.text + "\n" + trimmed, number: item.number, children: item.children)
            }
            if let last = numberedFlat.indices.last {
                numberedFlat[last].item = extended(numberedFlat[last].item)
                return true
            }
            if let last = bulletFlat.indices.last {
                bulletFlat[last].item = extended(bulletFlat[last].item)
                return true
            }
            return false
        }
        func isBlockElementStart(_ trimmed: String, line: String) -> Bool {
            if trimmed.hasPrefix("#") {
                var level = 0
                var rest = trimmed[trimmed.startIndex...]
                while rest.first == "#" { level += 1; rest = rest.dropFirst() }
                if level <= 6, rest.first == " " || rest.isEmpty { return true }
            }
            if isTableRow(trimmed) || isSeparatorRow(trimmed) { return true }
            if trimmed == "$$" || (trimmed.hasPrefix("$$") && trimmed.hasSuffix("$$") && trimmed.count > 4) { return true }
            if trimmed.lowercased().hasPrefix("<details") { return true }
            if trimmed == "---" || trimmed == "***" || trimmed == "___" || trimmed == "- - -" || trimmed == "* * *" {
                return true
            }
            if listMarkerMatch(line) != nil { return true }
            if trimmed.hasPrefix("> ") || trimmed == ">" { return true }
            return false
        }

        for line in lines {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            let lower = trimmed.lowercased()

            if mathLines != nil {
                if trimmed == "$$" {
                    flushMath()
                } else if trimmed.hasSuffix("$$") {
                    // Closing delimiter after content on the same line:
                    // `x = $$ … $$` inline must close the block, or the rest of
                    // the message would be swallowed into one math block.
                    mathLines?.append(String(trimmed.dropLast(2)))
                    flushMath()
                } else {
                    mathLines?.append(line)
                }
                continue
            }

            if detailsLines != nil {
                detailsLines?.append(line)
                detailsDepth += detailsDepthChange(lower)
                if detailsDepth <= 0 {
                    flushDetails()
                }
                continue
            }

            if trimmed.hasPrefix("$$"), trimmed.hasSuffix("$$"), trimmed.count > 4 {
                flushProse(); flushBullets(); flushNumbered(); flushTable(); flushQuote()
                let inner = trimmed
                    .dropFirst(2)
                    .dropLast(2)
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                blocks.append(.math(String(inner)))
                continue
            }

            if trimmed == "$$" {
                flushProse(); flushBullets(); flushNumbered(); flushTable(); flushQuote()
                mathLines = []
                continue
            }

            if lower.hasPrefix("<details") {
                flushProse(); flushBullets(); flushNumbered(); flushTable(); flushQuote()
                detailsLines = [line]
                detailsDepth = detailsDepthChange(lower)
                if detailsDepth <= 0 {
                    flushDetails()
                }
                continue
            }

            // Blockquote
            if trimmed.hasPrefix("> ") || trimmed == ">" {
                flushProse(); flushBullets(); flushNumbered(); flushTable()
                let content = trimmed.hasPrefix("> ") ? String(trimmed.dropFirst(2)) : ""
                quoteLines.append(content)
                continue
            } else if !quoteLines.isEmpty {
                if trimmed.isEmpty || isBlockElementStart(trimmed, line: line) {
                    flushQuote()
                } else {
                    quoteLines.append(line)
                    continue
                }
            }

            // Table
            if isTableRow(trimmed) || isSeparatorRow(trimmed) {
                if tableLines == nil {
                    flushProse(); flushBullets(); flushNumbered()
                    tableLines = []
                }
                tableLines!.append(trimmed)
                continue
            } else if tableLines != nil {
                flushTable()
            }

            // Headings H1–H6
            if trimmed.hasPrefix("#") {
                var level = 0
                var rest = trimmed[trimmed.startIndex...]
                while rest.first == "#" { level += 1; rest = rest.dropFirst() }
                if level <= 6, rest.first == " " || rest.isEmpty {
                    flushProse(); flushBullets(); flushNumbered()
                    let headingText = String(rest).trimmingCharacters(in: .whitespaces)
                    blocks.append(.heading(level: level, text: headingText))
                    continue
                }
            }

            if let level = setextUnderlineLevel(trimmed), let title = proseLines.last,
               !title.trimmingCharacters(in: .whitespaces).isEmpty {
                proseLines.removeLast()
                flushProse()
                blocks.append(.heading(level: level, text: title.trimmingCharacters(in: .whitespaces)))
                continue
            }

            if trimmed == "---" || trimmed == "***" || trimmed == "___" || trimmed == "- - -" || trimmed == "* * *" {
                flushProse(); flushBullets(); flushNumbered(); flushTable(); flushQuote()
                blocks.append(.rule)
            } else if let marker = listMarkerMatch(line) {
                let trimmedLine = line.trimmingCharacters(in: .whitespaces)
                if let numbered = numberedListPrefix(trimmedLine) {
                    flushProse()
                    if marker.level > 0, !bulletFlat.isEmpty {
                        bulletFlat.append((marker.level, makeListItem(numbered.1, number: numbered.0)))
                    } else {
                        flushBullets()
                        let nested = marker.level > 0 && !numberedFlat.isEmpty
                        numberedFlat.append((marker.level, numbered.0, makeListItem(numbered.1, number: nested ? numbered.0 : nil)))
                    }
                } else if !numberedFlat.isEmpty, marker.level > 0 {
                    flushProse(); flushBullets()
                    numberedFlat.append((marker.level, 0, makeListItem(marker.content)))
                } else {
                    flushProse(); flushNumbered()
                    bulletFlat.append((marker.level, makeListItem(marker.content)))
                }
            } else if trimmed.isEmpty {
                flushBullets(); flushNumbered()
                proseLines.append(line)
            } else if !appendListContinuation(trimmed) {
                proseLines.append(line)
            }
        }
        if mathLines != nil { flushMath() }
        if detailsLines != nil {
            let raw = detailsLines?.joined(separator: "\n") ?? ""
            detailsLines = nil
            if !raw.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                blocks.append(.html(raw))
            }
        }
        flushProse(); flushBullets(); flushNumbered(); flushTable(); flushQuote()
        return blocks
    }


    private nonisolated static func setextUnderlineLevel(_ trimmed: String) -> Int? {
        guard trimmed.count >= 2 else { return nil }
        if trimmed.allSatisfy({ $0 == "=" }) { return 1 }
        if trimmed.allSatisfy({ $0 == "-" }) { return 2 }
        return nil
    }

    private nonisolated static let detailsOpenRegex = try? NSRegularExpression(
        pattern: #"<details(?=[\s>])"#, options: [.caseInsensitive]
    )
    private nonisolated static let summaryRegex = try? NSRegularExpression(
        pattern: #"<summary(?:\s[^>]*)?>([\s\S]*?)</summary>"#, options: [.caseInsensitive]
    )
    private nonisolated static let detailsOpenTagRegex = try? NSRegularExpression(
        pattern: #"<details(?:\s[^>]*)?>"#, options: [.caseInsensitive]
    )

    /// Net `<details>` nesting change of one (lowercased) line.
    private nonisolated static func detailsDepthChange(_ lower: String) -> Int {
        let opens = detailsOpenRegex?.numberOfMatches(in: lower, range: NSRange(location: 0, length: (lower as NSString).length)) ?? 0
        return opens - lower.components(separatedBy: "</details>").count + 1
    }

    /// Outer `<details>` only: its own `<summary>` and the matching closing tag
    /// come off, nested blocks stay in the body for the recursive parse.
    private nonisolated static func parseDetailsBlock(_ html: String) -> (summary: String, body: String) {
        var body = html as NSString
        if let open = detailsOpenTagRegex?.firstMatch(in: html, range: NSRange(location: 0, length: body.length)) {
            body = body.replacingCharacters(in: open.range, with: "") as NSString
        }
        var summary = String(localized: "Details")
        if let match = summaryRegex?.firstMatch(in: body as String, range: NSRange(location: 0, length: body.length)) {
            let nestedOpen = body.range(of: "<details", options: .caseInsensitive)
            if nestedOpen.location == NSNotFound || match.range.location < nestedOpen.location {
                summary = body.substring(with: match.range(at: 1)).trimmingCharacters(in: .whitespacesAndNewlines)
                body = body.replacingCharacters(in: match.range, with: "") as NSString
            }
        }
        let close = body.range(of: "</details>", options: [.caseInsensitive, .backwards])
        if close.location != NSNotFound {
            body = body.replacingCharacters(in: close, with: "") as NSString
        }
        return (summary, (body as String).trimmingCharacters(in: .whitespacesAndNewlines))
    }

    private nonisolated static func looksLikeHtmlBlock(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        return ["<!doctype", "<html", "<body", "<div", "<section", "<article", "<table", "<iframe", "<svg", "<canvas"]
            .contains { trimmed.hasPrefix($0) }
    }

    nonisolated static func numberedListPrefix(_ line: String) -> (Int, String)? {
        var i = line.startIndex
        var digits = ""
        while i < line.endIndex, let ascii = line[i].asciiValue, ascii >= 48, ascii <= 57 {
            digits.append(line[i])
            i = line.index(after: i)
        }
        guard !digits.isEmpty, digits.count <= 9, i < line.endIndex, (line[i] == "." || line[i] == ")") else { return nil }
        let afterDot = line.index(after: i)
        guard afterDot < line.endIndex, line[afterDot] == " " else { return nil }
        return (Int(digits) ?? 1, String(line[line.index(after: afterDot)...]))
    }
}
