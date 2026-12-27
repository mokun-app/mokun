import Foundation

extension ToolDiffPreviewData {
    /// Prefer structured `presentation.diff` / step.diff; fall back to tool text
    /// (JSON with embedded unified diff, or raw `@@` hunks — e.g. git_diff).
    public static func parse(toolName: String?, text: String, structuredDiff: String? = nil) -> ToolDiffPreviewData? {
        let normalizedTool = toolName?.lowercased() ?? ""
        if let structuredDiff, !structuredDiff.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            if let preview = parseUnifiedDiff(structuredDiff, fallbackPath: normalizedTool.isEmpty ? "file" : normalizedTool) {
                return preview
            }
        }

        guard text.contains("@@") else { return nil }

        let payload = WorkspaceDiffPayload.parse(text)
        let diff = payload.diff ?? text
        guard diff.contains("@@") else { return nil }
        return parseUnifiedDiff(diff, fallbackPath: payload.path ?? normalizedTool)
    }

    /// Every file the diff changes, each with its own hunks: a call that wrote several files ships
    /// one joined diff, and `parse` alone would file all of it under the first path.
    public static func parseAll(toolName: String?, text: String, structuredDiff: String? = nil) -> [ToolDiffPreviewData] {
        if let structuredDiff {
            let sections = DiffStatsPlane.splitDiffByFile(structuredDiff)
            if sections.count > 1 {
                return sections.compactMap { parse(toolName: toolName, text: "", structuredDiff: $0.diff) }
            }
        }
        return parse(toolName: toolName, text: text, structuredDiff: structuredDiff).map { [$0] } ?? []
    }

    private static func parseUnifiedDiff(_ diff: String, fallbackPath: String) -> ToolDiffPreviewData? {
        // "\r\n" is one Character in Swift, so it needs its own separator.
        var lines = diff.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }.map(String.init)
        // The line break that ends the diff starts no line of its own.
        if lines.last?.isEmpty == true { lines.removeLast() }
        var reader = ToolDiffReader(path: fallbackPath)
        for line in lines { reader.read(line) }
        reader.closeHunk()

        guard !reader.hunks.isEmpty else { return nil }
        return ToolDiffPreviewData(
            id: "\(reader.path)-\(reader.hunks.count)-\(stableContentDigest(diff))",
            path: reader.path,
            hunks: reader.hunks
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
}

/// Reads a unified diff line by line into hunks.
private struct ToolDiffReader {
    var path: String
    var hunks: [ToolDiffHunk] = []
    private var pathFromHeader = false
    private var header: String?
    private var rows: [ToolDiffRow] = []
    private var oldLine = 0
    private var newLine = 0

    init(path: String) {
        self.path = path
    }

    mutating func read(_ raw: String) {
        if raw.hasPrefix("diff --git ") {
            closeHunk()
            header = nil
            return
        }
        // File headers precede the first hunk of a file; inside a hunk
        // `+++`/`---` are content (`++i;`, `-- comment`).
        if header == nil, readFileHeader(raw) { return }
        if raw.hasPrefix("@@") {
            closeHunk()
            header = raw
            (oldLine, newLine) = Self.hunkStarts(raw)
            return
        }
        guard header != nil else { return }
        readContent(raw)
    }

    mutating func closeHunk() {
        guard let header else { return }
        hunks.append(
            ToolDiffHunk(
                id: "\(hunks.count)-\(header)",
                header: header,
                rows: Self.pairChangeRuns(rows),
                unifiedSource: rows
            )
        )
        rows = []
    }

    private mutating func readFileHeader(_ raw: String) -> Bool {
        if raw.hasPrefix("+++ ") {
            if !pathFromHeader, let headerPath = Self.cleanPath(String(raw.dropFirst(4))) {
                path = headerPath
                pathFromHeader = true
            }
            return true
        }
        return raw.hasPrefix("--- ")
    }

    private mutating func readContent(_ raw: String) {
        if raw.hasPrefix("+") {
            rows.append(ToolDiffRow(before: nil, after: ToolDiffLine(number: newLine, text: String(raw.dropFirst()), kind: .added)))
            newLine += 1
        } else if raw.hasPrefix("-") {
            rows.append(ToolDiffRow(before: ToolDiffLine(number: oldLine, text: String(raw.dropFirst()), kind: .removed), after: nil))
            oldLine += 1
        } else if !raw.hasPrefix("\\") {
            let text = raw.hasPrefix(" ") ? String(raw.dropFirst()) : raw
            rows.append(
                ToolDiffRow(
                    before: ToolDiffLine(number: oldLine, text: text, kind: .context),
                    after: ToolDiffLine(number: newLine, text: text, kind: .context)
                )
            )
            oldLine += 1
            newLine += 1
        }
    }

    /// Pairs each run of removed lines with the added lines that follow it (side by side).
    private static func pairChangeRuns(_ rows: [ToolDiffRow]) -> [ToolDiffRow] {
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

    /// The file a `+++` header names; `nil` for `/dev/null`, which names none.
    private static func cleanPath(_ value: String) -> String? {
        var path = value.trimmingCharacters(in: .whitespaces)
        if let tab = path.firstIndex(of: "\t") {
            path = String(path[..<tab])
        }
        if path.hasPrefix("b/") || path.hasPrefix("a/") {
            path = String(path.dropFirst(2))
        }
        return path == "/dev/null" ? nil : path
    }

    private static func hunkStarts(_ header: String) -> (Int, Int) {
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
