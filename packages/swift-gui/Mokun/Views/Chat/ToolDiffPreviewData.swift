import MokunGUIKit

/// Paging of a long inline diff: the parser and its value types are the Kit's. Each step shows as many
/// lines again as are on screen, so a long diff is read in a few clicks.
enum ToolDiffRenderWindow {
    static let initialLineCount = 40

    static func lineCount(of preview: ToolDiffPreviewData, unified: Bool) -> Int {
        unified ? preview.hunks.reduce(0) { $0 + $1.unifiedLines.count } : preview.lineCount
    }

    /// How many lines of each hunk fit into `limit`: paired rows, or one-column lines when `unified`.
    static func rowCounts(for hunks: [ToolDiffHunk], limit: Int, unified: Bool = false) -> [Int] {
        var remaining = max(0, limit)
        return hunks.map { hunk in
            let visibleCount = min(unified ? hunk.unifiedLines.count : hunk.rows.count, remaining)
            remaining -= visibleCount
            return visibleCount
        }
    }
}
