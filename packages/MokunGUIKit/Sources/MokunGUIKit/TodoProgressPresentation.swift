import Foundation

/// Shared display rules for the session todo list (Mac + Companion).
///
/// Mirrors the runtime `TodoStatus` (`runtime/src/tools/todo.ts`:
/// `pending | in_progress | completed | cancelled`). A status is shown as the
/// runtime sent it. The one fact the list carries besides status is whether an
/// item belongs to the current submit (`TodoItem.current`, runtime
/// `projectTodosForWire`): a plan the model finished — or left — in an earlier
/// turn is history, so its items are never shown as the step in play.
public struct TodoProgressPresentation: Equatable, Sendable {
    /// Effective status per item, index-aligned with the input.
    public let statuses: [String]
    /// The statuses of the items to do, one per segment of a plan's bar: a cancelled item
    /// counts only in a plan that was cancelled whole.
    public let countedStatuses: [String]
    public let completedCount: Int
    /// Index of the first item shown as in progress.
    public let activeIndex: Int?
    /// Every item settled.
    public let allDone: Bool

    /// `current`: per item, whether it belongs to the current submit (index-aligned
    /// with `raw`); nil or a short list reads every missing entry as current.
    public init(statuses raw: [String], current: [Bool]? = nil) {
        let settled = !raw.isEmpty && raw.allSatisfy { !Self.isOpenWork($0) }
        let effective = raw.enumerated().map { index, status in
            status == "in_progress" && !(current?[safe: index] ?? true) ? "pending" : status
        }
        statuses = effective
        completedCount = raw.filter { $0 == "completed" }.count
        let kept = effective.filter { $0 != "cancelled" }
        countedStatuses = kept.isEmpty ? effective : kept
        activeIndex = effective.firstIndex(of: "in_progress")
        allDone = settled
    }

    public var totalCount: Int { countedStatuses.count }

    public static func isOpenWork(_ status: String) -> Bool {
        status == "pending" || status == "in_progress"
    }

    /// Compact counter, e.g. `2/5`.
    public var progressLabel: String { "\(completedCount)/\(totalCount)" }
}

private extension Array {
    subscript(safe index: Int) -> Element? { indices.contains(index) ? self[index] : nil }
}
