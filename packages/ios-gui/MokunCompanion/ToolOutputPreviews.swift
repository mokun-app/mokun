import Foundation
import SwiftUI
import MokunGUIKit

// Tool-output previews (diff / read / web) ported verbatim from
// packages/swift-gui …/{ToolDiffPreview,ToolReadPreview,ToolWebPreview}.swift.
// `MokunTheme`/`MokunType` resolve through the RailCompat shim.

// MARK: - Diff preview

/// A diff on the phone: one column, removed lines then added ones under each hunk's header, every line
/// wrapping in place. Side by side columns would scroll sideways and cut lines on a phone's width.
struct ToolDiffPreview: View {
    let preview: ToolDiffPreviewData
    var showsChromeHeader: Bool = true

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            if showsChromeHeader {
                HStack(spacing: CompanionSpace.s6) {
                    Image(systemName: "arrow.left.arrow.right")
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(MokunTheme.inkMuted)
                    Text(preview.path)
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    DiffStatBadges(additions: preview.additions, deletions: preview.deletions)
                    Spacer(minLength: 0)
                }
            }
            ForEach(preview.hunks) { hunk in
                ToolDiffHunkView(hunk: hunk)
            }
        }
        .padding(.vertical, showsChromeHeader ? 4 : 0)
    }
}

private struct ToolDiffHunkView: View {
    let hunk: ToolDiffHunk
    @ScaledMetric(relativeTo: .caption) private var numberWidth: CGFloat = 28

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            Text(hunk.header)
                .companionFont(MokunType.mono(MokunType.railDetailSize, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.tail)
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s6)
            ForEach(Array(hunk.unifiedLines.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
                    Text(line.number.formatted(.number.grouping(.never)))
                        .companionFont(MokunType.railMono)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: numberWidth, alignment: .trailing)
                    Text(line.text.isEmpty ? " " : line.text)
                        .companionFont(MokunType.railMono)
                        .foregroundStyle(foreground(line.kind))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s2)
                // Straight edges: a changed line is a band across the block, not a pill.
                .background(Rectangle().fill(background(line.kind)))
                .accessibilityElement(children: .combine)
                .accessibilityLabel(accessibilityLabel(line))
            }
        }
        .padding(.bottom, CompanionSpace.s6)
        .background(Rectangle().fill(CompanionTheme.panelMuted))
        .textSelection(.enabled)
    }

    private func background(_ kind: ToolDiffLine.Kind) -> Color {
        switch kind {
        case .removed: MokunTheme.danger.opacity(CompanionOpacity.tint)
        case .added: MokunTheme.success.opacity(CompanionOpacity.tint)
        case .context: .clear
        }
    }

    private func foreground(_ kind: ToolDiffLine.Kind) -> Color {
        switch kind {
        case .removed: MokunTheme.danger
        case .added: MokunTheme.success
        case .context: MokunTheme.inkSecondary
        }
    }

    private func accessibilityLabel(_ line: ToolDiffLine) -> String {
        switch line.kind {
        case .removed: String(localized: "Removed line \(line.number): \(line.text)")
        case .added: String(localized: "Added line \(line.number): \(line.text)")
        case .context: "\(line.number): \(line.text)"
        }
    }
}

struct ToolDiffPreviewData: Identifiable, Hashable {
    let id: String
    let path: String
    let hunks: [ToolDiffHunk]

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

    /// Parses once per distinct diff: row bodies ask on every re-evaluation, a streaming tick included.
    static func parse(toolName: String?, text: String, structuredDiff: String? = nil) -> ToolDiffPreviewData? {
        ToolDiffParseCache.shared.value(
            for: ToolDiffParseKey(toolName: toolName, text: text, structuredDiff: structuredDiff)
        ) { parseUncached(toolName: toolName, text: text, structuredDiff: structuredDiff) }
    }

    private static func parseUncached(toolName: String?, text: String, structuredDiff: String?) -> ToolDiffPreviewData? {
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

    static func isDiffStatTool(_ toolName: String?) -> Bool {
        DiffStatsPlane.isDiffStatTool(toolName)
    }

    static func lineCounts(toolName: String?, text: String, structuredDiff: String? = nil) -> (additions: Int, deletions: Int)? {
        guard isDiffStatTool(toolName) else { return nil }
        if let preview = parse(toolName: toolName, text: text, structuredDiff: structuredDiff) {
            let adds = preview.additions
            let dels = preview.deletions
            if adds > 0 || dels > 0 { return (adds, dels) }
        }
        return countRawUnifiedDiff(structuredDiff ?? text)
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
        guard source.contains("@@") || source.contains("\n+++ ") || source.contains("\n--- ") else {
            return nil
        }
        var additions = 0
        var deletions = 0
        for line in source.components(separatedBy: "\n") {
            if line.hasPrefix("+++") || line.hasPrefix("---") { continue }
            if line.hasPrefix("+") { additions += 1 }
            else if line.hasPrefix("-") { deletions += 1 }
        }
        if additions == 0 && deletions == 0 { return nil }
        return (additions, deletions)
    }

    private static func parseUnifiedDiff(_ diff: String, fallbackPath: String) -> ToolDiffPreviewData? {
        let lines = diff.components(separatedBy: "\n")
        var path = fallbackPath
        var hunks: [ToolDiffHunk] = []
        var currentHeader: String?
        var currentRows: [ToolDiffRow] = []
        var oldLine = 0
        var newLine = 0

        var rowId: String { "\(hunks.count).\(currentRows.count)" }

        func flush() {
            guard let currentHeader else { return }
            hunks.append(ToolDiffHunk(id: "\(hunks.count)-\(currentHeader)", header: currentHeader, rows: currentRows))
            currentRows = []
        }

        for raw in lines {
            if raw.hasPrefix("+++ ") {
                path = cleanPath(String(raw.dropFirst(4)))
                continue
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

            if raw.hasPrefix("+"), !raw.hasPrefix("+++") {
                let text = String(raw.dropFirst())
                currentRows.append(
                    ToolDiffRow(id: rowId, before: nil, after: ToolDiffLine(number: newLine, text: text, kind: .added))
                )
                newLine += 1
            } else if raw.hasPrefix("-"), !raw.hasPrefix("---") {
                let text = String(raw.dropFirst())
                currentRows.append(
                    ToolDiffRow(id: rowId, before: ToolDiffLine(number: oldLine, text: text, kind: .removed), after: nil)
                )
                oldLine += 1
            } else if raw.hasPrefix("\\") {
                continue
            } else {
                let text = raw.hasPrefix(" ") ? String(raw.dropFirst()) : raw
                currentRows.append(
                    ToolDiffRow(
                        id: rowId,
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
        return ToolDiffPreviewData(id: "\(path)-\(hunks.count)-\(diff.count)", path: path, hunks: hunks)
    }

    private static func cleanPath(_ value: String) -> String {
        var path = value.trimmingCharacters(in: .whitespaces)
        if let tab = path.firstIndex(of: "\t") { path = String(path[..<tab]) }
        if path.hasPrefix("b/") || path.hasPrefix("a/") { path = String(path.dropFirst(2)) }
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

    /// The hunk read top to bottom in one column: context once, and within a change its removed lines
    /// before its added ones.
    var unifiedLines: [ToolDiffLine] {
        var lines: [ToolDiffLine] = []
        var removed: [ToolDiffLine] = []
        var added: [ToolDiffLine] = []
        for row in rows {
            if row.before?.kind == .context || row.after?.kind == .context {
                lines += removed + added
                removed = []
                added = []
                if let context = row.after ?? row.before { lines.append(context) }
                continue
            }
            if let before = row.before, before.kind == .removed { removed.append(before) }
            if let after = row.after, after.kind == .added { added.append(after) }
        }
        return lines + removed + added
    }
}

struct ToolDiffRow: Identifiable, Hashable {
    /// Hunk index and row position: the same diff parses to the same ids, so a re-render keeps its cells.
    let id: String
    let before: ToolDiffLine?
    let after: ToolDiffLine?
}

struct ToolDiffLine: Hashable {
    enum Kind: Hashable { case context, removed, added }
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


struct ToolDiffParseKey: Hashable {
    let toolName: String?
    let text: String
    let structuredDiff: String?
}

/// Recent parses, oldest dropped first.
final class ToolDiffParseCache: @unchecked Sendable {
    static let shared = ToolDiffParseCache()

    /// Diffs held at once: the open step bodies of a few turns.
    /// @provenance design
    static let capacity = 32

    private let lock = NSLock()
    private var entries: [ToolDiffParseKey: ToolDiffPreviewData?] = [:]
    private var order: [ToolDiffParseKey] = []

    func value(for key: ToolDiffParseKey, make: () -> ToolDiffPreviewData?) -> ToolDiffPreviewData? {
        lock.lock()
        if let hit = entries[key] { lock.unlock(); return hit }
        lock.unlock()
        let made = make()
        lock.lock()
        defer { lock.unlock() }
        if !entries.keys.contains(key) {
            entries[key] = made
            order.append(key)
            if order.count > Self.capacity { entries.removeValue(forKey: order.removeFirst()) }
        }
        return made
    }
}
