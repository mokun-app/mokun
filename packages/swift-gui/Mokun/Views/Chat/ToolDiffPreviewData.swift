import SwiftUI
import MokunGUIKit

struct ToolDiffPreviewData: Identifiable, Hashable {
    let id: String
    let path: String
    let hunks: [ToolDiffHunk]

    var lineCount: Int {
        hunks.reduce(0) { $0 + $1.rows.count }
    }

    var additions: Int {
        hunks.reduce(0) { total, hunk in
            total + hunk.rows.filter { $0.after?.kind == .added }.count
        }
    }

    var deletions: Int {
        hunks.reduce(0) { total, hunk in
            total + hunk.rows.filter { $0.before?.kind == .removed }.count
        }
    }

    /// Prefer structured `presentation.diff` / step.diff; fall back to tool text
    /// (JSON with embedded unified diff, or raw `@@` hunks — e.g. git_diff).
    static func parse(toolName: String?, text: String, structuredDiff: String? = nil) -> ToolDiffPreviewData? {
        let normalizedTool = toolName?.lowercased() ?? ""
        if let structuredDiff, !structuredDiff.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let preview = parseUnifiedDiff(structuredDiff, fallbackPath: normalizedTool.isEmpty ? "file" : normalizedTool) {
                return preview
            }
        }

        guard isDiffStatTool(toolName)
            || normalizedTool == "git_diff"
            || text.contains("@@") else {
            return nil
        }

        let payload = WorkspaceDiffPayload.parse(text)
        let diff = payload.diff ?? text
        guard diff.contains("@@") else { return nil }
        return parseUnifiedDiff(diff, fallbackPath: payload.path ?? normalizedTool)
    }

    /// Every file the diff changes, each with its own hunks: a call that wrote several files ships
    /// one joined diff, and `parse` alone would file all of it under the first path.
    static func parseAll(toolName: String?, text: String, structuredDiff: String? = nil) -> [ToolDiffPreviewData] {
        if let structuredDiff {
            let sections = MokunGUIKit.DiffStatsPlane.splitDiffByFile(structuredDiff)
            if sections.count > 1 {
                return sections.compactMap { parse(toolName: toolName, text: "", structuredDiff: $0.diff) }
            }
        }
        return parse(toolName: toolName, text: text, structuredDiff: structuredDiff).map { [$0] } ?? []
    }

    /// Write/diff tools only — never count bullet/`-` lines from Playwright, shell, etc.
    static func isDiffStatTool(_ toolName: String?) -> Bool {
        MokunGUIKit.DiffStatsPlane.isDiffStatTool(toolName)
    }

    /// Lightweight +/− counts without building the full hunk preview tree.
    static func lineCounts(toolName: String?, text: String, structuredDiff: String? = nil) -> (additions: Int, deletions: Int)? {
        guard isDiffStatTool(toolName) else { return nil }
        let source = structuredDiff.flatMap { value in
            value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : value
        } ?? text
        return countRawUnifiedDiff(source)
    }

    private static func countRawUnifiedDiff(_ text: String) -> (additions: Int, deletions: Int)? {
        var source = text
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("{"),
           let data = trimmed.data(using: .utf8),
           let payload = try? JSONDecoder().decode(WorkspaceDiffPayload.self, from: data),
           let diff = payload.diff, !diff.isEmpty {
            source = diff
        }
        // Require unified-diff markers — bare `- bullet` lines are not deletions.
        guard source.contains("@@") || source.contains("\n+++ ") || source.contains("\n--- ") else {
            return nil
        }
        var additions = 0
        var deletions = 0
        let hasHunks = source.contains("@@")
        var inHunk = false
        for line in source.components(separatedBy: "\n") {
            if line.hasPrefix("@@") { inHunk = true; continue }
            if line.hasPrefix("diff --git ") { inHunk = false; continue }
            // `+++`/`---` are file headers only outside a hunk; inside one they
            // are real lines (`-- comment` deleted, `++i;` added).
            if hasHunks ? !inHunk : (line.hasPrefix("+++") || line.hasPrefix("---")) { continue }
            if line.hasPrefix("+") { additions += 1 }
            else if line.hasPrefix("-") { deletions += 1 }
        }
        if additions == 0 && deletions == 0 { return nil }
        return (additions, deletions)
    }

    private static func parseUnifiedDiff(_ diff: String, fallbackPath: String) -> ToolDiffPreviewData? {
        // "\r\n" is one Character in Swift, so it needs its own separator.
        let lines = diff.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }.map(String.init)
        var path = fallbackPath
        var hunks: [ToolDiffHunk] = []
        var currentHeader: String?
        var currentRows: [ToolDiffRow] = []
        var oldLine = 0
        var newLine = 0

        var pathFromHeader = false
        func flush() {
            guard let currentHeader else { return }
            hunks.append(
                ToolDiffHunk(
                    id: "\(hunks.count)-\(currentHeader)",
                    header: currentHeader,
                    rows: pairChangeRuns(currentRows),
                    unifiedSource: currentRows
                )
            )
            currentRows = []
        }
        for raw in lines {
            if raw.hasPrefix("diff --git ") {
                flush()
                currentHeader = nil
                continue
            }
            // File headers precede the first hunk of a file; inside a hunk
            // `+++`/`---` are content (`++i;`, `-- comment`).
            if currentHeader == nil {
                if raw.hasPrefix("+++ ") {
                    let headerPath = cleanPath(String(raw.dropFirst(4)))
                    if !pathFromHeader, headerPath != "new file" {
                        path = headerPath
                        pathFromHeader = true
                    }
                }
                if raw.hasPrefix("+++ ") || raw.hasPrefix("--- ") { continue }
            }

            if raw.hasPrefix("@@") {
                flush()
                currentHeader = raw
                let starts = parseHunkStarts(raw)
                oldLine = starts.old
                newLine = starts.new
                continue
            }

            guard currentHeader != nil else { continue }

            if raw.hasPrefix("+") {
                let text = String(raw.dropFirst())
                currentRows.append(ToolDiffRow(before: nil, after: ToolDiffLine(number: newLine, text: text, kind: .added)))
                newLine += 1
            } else if raw.hasPrefix("-") {
                let text = String(raw.dropFirst())
                currentRows.append(ToolDiffRow(before: ToolDiffLine(number: oldLine, text: text, kind: .removed), after: nil))
                oldLine += 1
            } else if raw.hasPrefix("\\") {
                continue
            } else {
                let text = raw.hasPrefix(" ") ? String(raw.dropFirst()) : raw
                currentRows.append(
                    ToolDiffRow(
                        before: ToolDiffLine(number: oldLine, text: text, kind: .context),
                        after: ToolDiffLine(number: newLine, text: text, kind: .context)
                    )
                )
                oldLine += 1
                newLine += 1
            }
        }
        flush()

        guard !hunks.isEmpty else { return nil }
        return ToolDiffPreviewData(
            id: "\(path)-\(hunks.count)-\(stableContentDigest(diff))",
            path: path,
            hunks: hunks
        )
    }

    /// Compact, deterministic content identity for render-state resets without
    /// retaining a second copy of the unified diff as the view identity.
    private static func stableContentDigest(_ value: String) -> String {
        var digest: UInt64 = 14_695_981_039_346_656_037
        for byte in value.utf8 {
            digest ^= UInt64(byte)
            digest &*= 1_099_511_628_211
        }
        return String(digest, radix: 16)
    }

    /// Pairs each run of removed lines with the added lines that follow it (side by side).
    static func pairChangeRuns(_ rows: [ToolDiffRow]) -> [ToolDiffRow] {
        var out: [ToolDiffRow] = []
        var (removed, added): ([ToolDiffLine], [ToolDiffLine]) = ([], [])
        func flushRun() {
            for i in 0..<max(removed.count, added.count) {
                out.append(ToolDiffRow(before: i < removed.count ? removed[i] : nil, after: i < added.count ? added[i] : nil))
            }
            (removed, added) = ([], [])
        }
        for row in rows {
            if let before = row.before, before.kind == .removed, row.after == nil {
                if !added.isEmpty { flushRun() }
                removed.append(before)
            } else if let after = row.after, after.kind == .added, row.before == nil {
                added.append(after)
            } else {
                flushRun()
                out.append(row)
            }
        }
        flushRun()
        return out
    }

    private static func cleanPath(_ value: String) -> String {
        var path = value.trimmingCharacters(in: .whitespaces)
        if let tab = path.firstIndex(of: "\t") {
            path = String(path[..<tab])
        }
        if path.hasPrefix("b/") || path.hasPrefix("a/") {
            path = String(path.dropFirst(2))
        }
        return path == "/dev/null" ? "new file" : path
    }

    private static func parseHunkStarts(_ header: String) -> (old: Int, new: Int) {
        let pattern = #"@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return (0, 0) }
        let range = NSRange(header.startIndex..<header.endIndex, in: header)
        guard let match = regex.firstMatch(in: header, range: range),
              let oldRange = Range(match.range(at: 1), in: header),
              let newRange = Range(match.range(at: 2), in: header) else {
            return (0, 0)
        }
        return (Int(header[oldRange]) ?? 0, Int(header[newRange]) ?? 0)
    }
}

struct ToolDiffHunk: Identifiable, Hashable {
    let id: String
    let header: String
    let rows: [ToolDiffRow]
    let unifiedLines: [ToolDiffUnifiedLine]

    /// `unifiedSource`: rows in diff order (a run's removals before its additions); `rows` may be paired for side by side.
    init(id: String, header: String, rows: [ToolDiffRow], unifiedSource: [ToolDiffRow]? = nil) {
        self.id = id
        self.header = header
        self.rows = rows
        self.unifiedLines = Self.makeUnifiedLines(id: id, rows: unifiedSource ?? rows)
    }

    /// Flatten the before/after pairing back into a single unified sequence.
    private static func makeUnifiedLines(id: String, rows: [ToolDiffRow]) -> [ToolDiffUnifiedLine] {
        var out: [ToolDiffUnifiedLine] = []
        for (index, row) in rows.enumerated() {
            if let before = row.before, before.kind == .context {
                out.append(ToolDiffUnifiedLine(id: "\(id)-c\(index)", line: before))
                continue
            }
            if let before = row.before {
                out.append(ToolDiffUnifiedLine(id: "\(id)-r\(index)", line: before))
            }
            if let after = row.after, after.kind != .context {
                out.append(ToolDiffUnifiedLine(id: "\(id)-a\(index)", line: after))
            } else if let after = row.after, row.before == nil {
                out.append(ToolDiffUnifiedLine(id: "\(id)-a\(index)", line: after))
            }
        }
        return out
    }
}

struct ToolDiffUnifiedLine: Identifiable, Hashable {
    let id: String
    let line: ToolDiffLine

    var marker: String {
        switch line.kind {
        case .added: return "+"
        case .removed: return "−"
        case .context: return " "
        }
    }
}

struct ToolDiffRow: Identifiable, Hashable {
    let id: String
    let before: ToolDiffLine?
    let after: ToolDiffLine?

    init(before: ToolDiffLine?, after: ToolDiffLine?) {
        self.before = before
        self.after = after
        self.id = "b:\(Self.identityPart(before))|a:\(Self.identityPart(after))"
    }

    private static func identityPart(_ line: ToolDiffLine?) -> String {
        guard let line else { return "-" }
        let kind: String
        switch line.kind {
        case .context: kind = "c"
        case .removed: kind = "r"
        case .added: kind = "a"
        }
        // Line number + kind is unique within its hunk and remains stable if
        // the changed text is updated in place.
        return "\(line.number)-\(kind)"
    }
}

enum ToolDiffRenderWindow {
    static let initialLineCount = 40
    static let pageSize = 40

    static func rowCounts(for hunks: [ToolDiffHunk], limit: Int) -> [Int] {
        var remaining = max(0, limit)
        return hunks.map { hunk in
            let visibleCount = min(hunk.rows.count, remaining)
            remaining -= visibleCount
            return visibleCount
        }
    }
}

struct ToolDiffLine: Hashable {
    enum Kind: Hashable {
        case context
        case removed
        case added
    }

    let number: Int
    let text: String
    let kind: Kind
}

private struct WorkspaceDiffPayload: Decodable {
    let path: String?
    let diff: String?

    static func parse(_ text: String) -> WorkspaceDiffPayload {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("{"), let data = trimmed.data(using: .utf8) else {
            return WorkspaceDiffPayload(path: nil, diff: nil)
        }
        return (try? JSONDecoder().decode(WorkspaceDiffPayload.self, from: data))
            ?? WorkspaceDiffPayload(path: nil, diff: nil)
    }
}
