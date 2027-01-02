import Foundation
import Observation

/// The one answer to "which inspector slots have content", shared by the
/// inspector column, its popover and the rail. Owns what is not derivable from
/// the session on every render: the background task list and the git verdict.
@MainActor
@Observable
final class InspectorSlotsModel {
    let background: BackgroundTasksModel
    /// The runtime's `repo` verdict for the Code workspace; nil until known.
    private(set) var isGitRepository: Bool?

    init(background: BackgroundTasksModel = BackgroundTasksModel()) {
        self.background = background
    }

    /// The runtime's `repo` when it sent one, else the local `.git` probe an older runtime needs.
    static func repositoryVerdict(runtime: Bool?, localProbe: Bool) -> Bool {
        runtime ?? localProbe
    }

    func facts(api: MokunAPIService, mode: MokunSurfaceMode) -> InspectorSlotFacts {
        let folderAvailable = InspectorTab.folderAvailable(
            mode: mode,
            workspaceRoot: api.scope?.workspaceRoot,
            workingFolder: api.scope?.workingFolder
        )
        let rosterRunning = api.liveTurn.activeSubAgents.filter(\.isRunning).count
        return InspectorSlotFacts(
            mode: mode,
            folderAvailable: folderAvailable,
            isGitRepository: folderAvailable && (isGitRepository ?? false),
            hasSubAgents: api.transcriptFacts.hasSubAgentRuns || !api.liveTurn.activeSubAgents.isEmpty,
            runningSubAgents: max(api.transcriptFacts.runningSubAgentCount, rosterRunning),
            hasBackgroundTasks: !background.tasks.isEmpty,
            runningBackgroundTasks: background.runningCount
        )
    }

    func slots(api: MokunAPIService, mode: MokunSurfaceMode) -> [InspectorSlot] {
        InspectorSlot.all(facts(api: api, mode: mode))
    }

    func startPolling() { background.startPolling() }
    func stopPolling() { background.cancelPendingWork() }

    /// Asks the runtime whether the workspace is a git work tree; only Code has a Changes slot.
    func refreshGit(api: MokunAPIService, mode: MokunSurfaceMode) async {
        guard mode == .code, let root = api.scope?.workspaceRoot.nilIfEmpty else {
            isGitRepository = false
            return
        }
        let local = workspaceHasGitRepository(at: root)
        do {
            switch try await api.loadWorkspaceGitChanges() {
            case .unchanged: isGitRepository = true
            case .changed(_, _, let repo, _): isGitRepository = Self.repositoryVerdict(runtime: repo, localProbe: local)
            }
        } catch {
            guard !Task.isCancelled else { return }
            isGitRepository = local
        }
    }
}
