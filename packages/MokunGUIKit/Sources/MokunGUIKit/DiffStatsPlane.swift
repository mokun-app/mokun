import Foundation

/// Unified-diff helpers shared by Mac and Companion. Which rows count toward a diff total is the
/// runtime's `countsInDiff`.
public enum DiffStatsPlane {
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
