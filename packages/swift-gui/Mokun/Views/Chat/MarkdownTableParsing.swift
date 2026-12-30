// Chat/MarkdownTableParsing.swift
// Table row/separator recognition and cell splitting for MarkdownText.parseProseBlocks.

import Foundation

extension MarkdownText {
    nonisolated static func isMarkdownTableRow(_ line: String) -> Bool {
        let t = line.trimmingCharacters(in: .whitespaces)
        guard t.contains("|"), !isMarkdownTableSeparatorRow(t) else { return false }
        let cells = splitTableRow(t).count
        // A one-column row only counts when it is fenced by pipes on both sides.
        return cells >= 2 || (t.count >= 3 && t.hasPrefix("|") && t.hasSuffix("|"))
    }

    nonisolated static func isMarkdownTableSeparatorRow(_ line: String) -> Bool {
        let t = line.trimmingCharacters(in: .whitespaces)
        guard t.contains("|") else { return false }
        let inner = t.trimmingCharacters(in: CharacterSet(charactersIn: "|"))
        return !inner.isEmpty && inner.allSatisfy { $0 == "-" || $0 == ":" || $0 == " " || $0 == "|" }
    }

    nonisolated static func isMarkdownTableBlock(_ lines: [String]) -> Bool {
        guard lines.count >= 2 else { return false }
        return isMarkdownTableRow(lines[0]) && isMarkdownTableSeparatorRow(lines[1])
    }

    /// A table starts at a row with a separator row under it; a line that merely holds a `|` is text.
    nonisolated static func startsMarkdownTable(_ lines: [String], at index: Int) -> Bool {
        listMarkerMatch(lines[index]) == nil && isMarkdownTableBlock(Array(lines[index...].prefix(2)))
    }

    /// A list item ends the table above it.
    nonisolated static func continuesMarkdownTable(_ line: String) -> Bool {
        isMarkdownTableSeparatorRow(line) || (isMarkdownTableRow(line) && listMarkerMatch(line) == nil)
    }

    /// Split a markdown table row like `| A | B | C |` into `["A", "B", "C"]`.
    nonisolated static func splitTableRow(_ line: String) -> [String] {
        var s = line.trimmingCharacters(in: .whitespaces)
        if s.hasPrefix("|") { s = String(s.dropFirst()) }
        if s.hasSuffix("|") { s = String(s.dropLast()) }

        var cells: [String] = []
        var current = ""
        var escaped = false
        for ch in s {
            if escaped {
                // Only `\|` is an escape; any other backslash is literal text
                // (`C:\Users`, `\n`).
                if ch != "|" { current.append("\\") }
                current.append(ch)
                escaped = false
                continue
            }
            if ch == "\\" {
                escaped = true
                continue
            }
            if ch == "|" {
                cells.append(current.trimmingCharacters(in: .whitespaces))
                current = ""
                continue
            }
            current.append(ch)
        }
        if escaped { current.append("\\") }
        cells.append(current.trimmingCharacters(in: .whitespaces))
        return cells
    }

    /// Drop trailing columns that are empty in every row — common when markdown rows end with `| |`.
    nonisolated static func normalizeTable(headers: [String], rows: [[String]]) -> (headers: [String], rows: [[String]]) {
        var colCount = max(headers.count, rows.map(\.count).max() ?? 0)
        guard colCount > 0 else { return (headers, rows) }

        func columnIsEmpty(_ index: Int) -> Bool {
            let headerEmpty = index >= headers.count
                || headers[index].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            let rowsEmpty = rows.allSatisfy { row in
                index >= row.count || row[index].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
            return headerEmpty && rowsEmpty
        }

        while colCount > 1 && columnIsEmpty(colCount - 1) {
            colCount -= 1
        }

        let trimmedHeaders = (0..<colCount).map { index in
            index < headers.count ? headers[index] : ""
        }
        let trimmedRows = rows.map { row in
            (0..<colCount).map { index in
                index < row.count ? row[index] : ""
            }
        }
        return (trimmedHeaders, trimmedRows)
    }

    nonisolated static func splitTableAlignments(_ line: String) -> [TableAlignment] {
        splitTableRow(line).map { cell in
            let trimmed = cell.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix(":") && trimmed.hasSuffix(":") { return .center }
            if trimmed.hasSuffix(":") { return .trailing }
            return .leading
        }
    }
}
