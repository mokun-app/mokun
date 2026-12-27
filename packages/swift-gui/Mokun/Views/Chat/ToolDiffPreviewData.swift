import MokunGUIKit

/// Paging of a long inline diff: the parser and its value types are the Kit's.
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
