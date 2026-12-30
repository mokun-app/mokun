import Foundation

/// One file of a unified diff, parsed for display: hunks of before/after rows, and each hunk read in
/// one column. Value types only; every client draws them in its own views.
public struct ToolDiffPreviewData: Identifiable, Hashable, Sendable {
    public let id: String
    public let path: String
    public let hunks: [ToolDiffHunk]

    public init(id: String, path: String, hunks: [ToolDiffHunk]) {
        self.id = id
        self.path = path
        self.hunks = hunks
    }

    public var lineCount: Int {
        hunks.reduce(0) { $0 + $1.rows.count }
    }

    public var additions: Int {
        hunks.reduce(0) { total, hunk in
            total + hunk.rows.filter { $0.after?.kind == .added }.count
        }
    }

    public var deletions: Int {
        hunks.reduce(0) { total, hunk in
            total + hunk.rows.filter { $0.before?.kind == .removed }.count
        }
    }
}

public struct ToolDiffHunk: Identifiable, Hashable, Sendable {
    public let id: String
    public let header: String
    /// Removed and added runs paired side by side.
    public let rows: [ToolDiffRow]
    /// The hunk read top to bottom in one column, in diff order.
    public let unifiedLines: [ToolDiffUnifiedLine]

    /// `unifiedSource`: rows in diff order (a run's removals before its additions); `rows` may be paired for side by side.
    public init(id: String, header: String, rows: [ToolDiffRow], unifiedSource: [ToolDiffRow]? = nil) {
        self.id = id
        self.header = header
        self.rows = rows
        self.unifiedLines = Self.makeUnifiedLines(id: id, rows: unifiedSource ?? rows)
    }

    /// Flatten the before/after pairing back into a single unified sequence. An unchanged line carries its
    /// number in the new file: that is the line an editor opens and a comment names.
    private static func makeUnifiedLines(id: String, rows: [ToolDiffRow]) -> [ToolDiffUnifiedLine] {
        var out: [ToolDiffUnifiedLine] = []
        for (index, row) in rows.enumerated() {
            if let before = row.before, before.kind == .context {
                out.append(ToolDiffUnifiedLine(id: "\(id)-c\(index)", line: row.after ?? before))
                continue
            }
            if let before = row.before {
                out.append(ToolDiffUnifiedLine(id: "\(id)-r\(index)", line: before))
            }
            if let after = row.after, after.kind != .context || row.before == nil {
                out.append(ToolDiffUnifiedLine(id: "\(id)-a\(index)", line: after))
            }
        }
        return out
    }
}

public struct ToolDiffUnifiedLine: Identifiable, Hashable, Sendable {
    public let id: String
    public let line: ToolDiffLine

    public var marker: String {
        switch line.kind {
        case .added: return "+"
        case .removed: return "−"
        case .context: return " "
        }
    }
}

public struct ToolDiffRow: Identifiable, Hashable, Sendable {
    public let id: String
    public let before: ToolDiffLine?
    public let after: ToolDiffLine?

    public init(before: ToolDiffLine?, after: ToolDiffLine?) {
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

public struct ToolDiffLine: Hashable, Sendable {
    public enum Kind: Hashable, Sendable {
        case context
        case removed
        case added
    }

    public let number: Int
    public let text: String
    public let kind: Kind

    public init(number: Int, text: String, kind: Kind) {
        self.number = number
        self.text = text
        self.kind = kind
    }
}
