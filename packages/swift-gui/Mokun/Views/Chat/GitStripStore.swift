import Foundation
import Observation

/// Client state of the code-mode git strip: the action in
/// flight, and the runtime's reason for a failed action, which the composer
/// shows in its own notice line.
@MainActor
@Observable
final class GitStripStore {
    private(set) var runningAction: GitStripAction?
    /// The runtime's `reason` for the last failed action (composer notice line).
    var actionError: String?
    @ObservationIgnored private var actionTask: Task<Void, Never>?

    /// Runs while generating too — the runtime queues it like a typed message.
    func run(_ action: GitStripAction, perform: @escaping @MainActor (GitStripAction) async -> WorkbenchActionResult) {
        guard runningAction == nil else { return }
        runningAction = action
        actionError = nil
        actionTask = Task { [weak self] in
            let result = await perform(action)
            guard let self, !Task.isCancelled else { return }
            self.runningAction = nil
            if !result.success {
                self.actionError = result.reason ?? String(localized: "\(action.title) failed.")
            }
        }
    }

    func cancelPendingWork() {
        actionTask?.cancel()
        actionTask = nil
        runningAction = nil
    }
}
