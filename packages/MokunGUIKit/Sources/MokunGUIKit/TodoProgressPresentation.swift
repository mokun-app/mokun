import Foundation

/// Shared display rules for the session todo list (Mac + Companion).
///
/// Mirrors the runtime `TodoStatus` (`runtime/src/agent/todo.ts`:
/// `pending | in_progress | completed | cancelled`). The one non-obvious rule:
/// while the run is still generating, a list the model already marked fully
/// settled keeps its last item "in progress" (unless that one is cancelled) — otherwise the
/// panel claims "all done" while the turn is visibly still working.
public struct TodoProgressPresentation: Equatable, Sendable {
    /// Effective status per item, index-aligned with the input.
    public let statuses: [String]
    public let completedCount: Int
    public let totalCount: Int
    /// Index of the first item shown as in progress.
    public let activeIndex: Int?
    /// Every item settled and the run is idle.
    public let allDone: Bool

    public init(statuses raw: [String], isGenerating: Bool) {
        let settled = !raw.isEmpty && raw.allSatisfy { !Self.isOpenWork($0) }
        var effective = raw
        var completed = raw.filter { $0 == "completed" }.count
        if isGenerating, settled, let last = raw.indices.last, raw[last] != "cancelled" {
            effective[last] = "in_progress"
            completed = max(0, completed - 1)
        }
        statuses = effective
        completedCount = completed
        totalCount = raw.count
        activeIndex = effective.firstIndex(of: "in_progress")
        allDone = settled && !isGenerating
    }

    public static func isOpenWork(_ status: String) -> Bool {
        status == "pending" || status == "in_progress"
    }

    /// Compact counter, e.g. `2/5`.
    public var progressLabel: String { "\(completedCount)/\(totalCount)" }
}
