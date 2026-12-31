import Foundation
import Observation

/// Client state of the code-mode git strip: the action in
/// flight, and the runtime's reason for a failed action, which the composer
/// shows in its own notice line.
@MainActor
@Observable
final class GitStripStore {
    private(set) var runningAction: GitStripAction?
    /// A change to the pull request care is on its way.
    private(set) var isSettingCare = false
    @ObservationIgnored private var careTask: Task<Void, Never>?
    /// The runtime's `reason` for the last failed action (composer notice line).
    var actionError: String?
    @ObservationIgnored private var actionTask: Task<Void, Never>?
    /// The commit the user is looking over; nothing is committed before its button is pressed.
    private(set) var commit: GitCommitModel?

    /// Opens the commit card, or closes the open one.
    func openCommit(git: any GitCommitting) {
        guard commit == nil else { return closeCommit() }
        actionError = nil
        let model = GitCommitModel(git: git)
        commit = model
        model.start { await $0.load() }
    }

    func closeCommit() {
        commit?.cancelPendingWork()
        commit = nil
    }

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

    /// Starts, changes or (`nil`) ends the care of the pull request.
    func setCare(
        _ options: PullRequestCareOptions?,
        perform: @escaping @MainActor (PullRequestCareOptions?) async -> WorkbenchActionResult
    ) {
        actionError = nil
        careTask?.cancel()
        isSettingCare = true
        careTask = Task { [weak self] in
            let result = await perform(options)
            guard let self, !Task.isCancelled else { return }
            self.isSettingCare = false
            if !result.success {
                self.actionError = result.reason ?? String(localized: "The pull request could not be read.")
            }
        }
    }

    func cancelPendingWork() {
        careTask?.cancel()
        careTask = nil
        isSettingCare = false
        actionTask?.cancel()
        actionTask = nil
        runningAction = nil
    }
}
