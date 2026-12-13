import Foundation

/// Diff-Stats Plane — open/rail vs expand fidelity for write-tool +/− chips.
///
/// - **Rail / open:** structured scalars only.
/// - **Legacy text parse:** only when bodies are fully local (not deferred) and
///   scalars are missing — old sessions before runtime stats.
/// - **Hunk trees:** expand / Review hydrate on demand — never during open bake.
public enum DiffStatsPlane {
    /// Write/diff tools only — never count bullet/`-` lines from Playwright, shell, etc.
    public static func isDiffStatTool(_ toolName: String?) -> Bool {
        switch toolName?.lowercased() {
        case "workspace_edit", "workspace_edit_anchored", "workspace_replace",
             "workspace_replace_symbol", "workspace_write", "workspace_create",
             "workspace_append", "git_diff":
            return true
        default:
            return false
        }
    }

    /// Badge counts for the activity rail and turn collapse — no text walk when deferred.
    ///
    /// `legacyLineCounts` is invoked only when scalars are missing and the body is
    /// not deferred (app supplies `ToolDiffPreviewData.lineCounts` or equivalent).
    public static func resolveRailStats(
        toolName: String?,
        textDeferred: Bool?,
        presentationAdditions: Int?,
        presentationDeletions: Int?,
        iconIsWrite: Bool,
        legacyLineCounts: (() -> (additions: Int, deletions: Int)?)?
    ) -> (additions: Int?, deletions: Int?) {
        let eligible = isDiffStatTool(toolName) || iconIsWrite
        guard eligible else { return (nil, nil) }

        if presentationAdditions != nil || presentationDeletions != nil {
            return (presentationAdditions, presentationDeletions)
        }

        if textDeferred == true { return (nil, nil) }

        guard let counts = legacyLineCounts?() else {
            return (nil, nil)
        }
        return (
            counts.additions > 0 ? counts.additions : nil,
            counts.deletions > 0 ? counts.deletions : nil
        )
    }

    /// One file's section of a joined unified diff.
    public struct FileDiffSection: Equatable, Sendable {
        public let path: String
        public let diff: String

        public init(path: String, diff: String) {
            self.path = path
            self.diff = diff
        }
    }

    /// The sections of a joined unified diff, one per file header, in order; a repeated file is
    /// one (runtime `splitDiffByFile`). A file header is `--- x`, `+++ y`, `@@`: a hunk line
    /// always carries a sign or a space first, so a deleted `-- x` line is never one.
    public static func splitDiffByFile(_ diff: String) -> [FileDiffSection] {
        let lines = diff.split(omittingEmptySubsequences: false) { $0 == "\n" || $0 == "\r\n" }
            .map(String.init)
        var order: [String] = []
        var sections: [String: [String]] = [:]
        var current: String?
        for (index, line) in lines.enumerated() {
            if startsFile(lines, at: index) {
                let target = headerPath(lines[index + 1])
                let path = target == "/dev/null" ? headerPath(line) : target
                if sections[path] == nil {
                    order.append(path)
                    sections[path] = []
                } else {
                    sections[path]?.append("")
                }
                current = path
            }
            if let current { sections[current]?.append(line) }
        }
        return order.map { path in
            var body = (sections[path] ?? []).joined(separator: "\n")
            while let last = body.last, last.isWhitespace { body.removeLast() }
            return FileDiffSection(path: path, diff: body)
        }
    }

    private static func startsFile(_ lines: [String], at index: Int) -> Bool {
        lines[index].hasPrefix("--- ")
            && index + 2 < lines.count
            && lines[index + 1].hasPrefix("+++ ")
            && lines[index + 2].hasPrefix("@@")
    }

    private static func headerPath(_ line: String) -> String {
        let rest = line.dropFirst(4)
        let beforeTab = rest.split(separator: "\t", maxSplits: 1, omittingEmptySubsequences: false).first ?? rest
        return beforeTab.trimmingCharacters(in: .whitespaces)
    }
}
