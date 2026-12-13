import Foundation
import Observation

/// Live inventory of the workspace's background shell tasks (the model's
/// `shell_exec`/`shell_start` work), so a forgotten dev server has a
/// user-visible handle with a kill — the gap behind the trace's restart loop.
@MainActor
@Observable
final class BackgroundTasksModel {
    private(set) var tasks: [InspectorShellTaskItem] = []
    private(set) var lastError: String?

    private let shell: InspectorShellTaskRunning
    private var pollTask: Task<Void, Never>?

    init(shell: InspectorShellTaskRunning? = nil) {
        self.shell = shell ?? MokunAPIService.shared
    }

    var runningCount: Int {
        tasks.filter(\.isRunning).count
    }

    /// Live work first, in the order the runtime lists it.
    var runningTasks: [InspectorShellTaskItem] { tasks.filter(\.isRunning) }

    /// Settled work, most recently ended first.
    var finishedTasks: [InspectorShellTaskItem] {
        tasks.filter { !$0.isRunning }.sorted { ($0.endedAtMs ?? 0) > ($1.endedAtMs ?? 0) }
    }

    /// Polls immediately, then on the inspector's 4s cadence until cancelled.
    func startPolling() {
        guard pollTask == nil else { return }
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh()
                try? await Task.sleep(for: .seconds(4))
            }
        }
    }

    func cancelPendingWork() {
        pollTask?.cancel()
        pollTask = nil
    }

    func refresh() async {
        do {
            let all = try await shell.listInspectorShellTasks()
            guard !Task.isCancelled else { return }
            // The GUI terminal's own lane has its own UI; this panel tracks
            // the model's background work.
            tasks = all.filter { $0.origin != "inspector" }
            lastError = nil
        } catch {
            lastError = String(localized: "Could not list background tasks")
        }
    }

    func kill(_ task: InspectorShellTaskItem) async {
        do {
            let killed = try await shell.killInspectorShellTask(task.taskId)
            await refresh()
            // refresh() clears the error on success; a refused kill must outlive it.
            if !killed { lastError = String(localized: "Could not kill task") }
        } catch {
            lastError = String(localized: "Could not kill task")
        }
    }

    /// Human uptime ("4m", "1h 12m"); nil once the task has settled.
    func uptime(for task: InspectorShellTaskItem) -> String? {
        let endMs = task.endedAtMs ?? Date().timeIntervalSince1970 * 1000
        let seconds = max(0, Int((endMs - task.startedAtMs) / 1000))
        let units: Set<Duration.UnitsFormatStyle.Unit> = seconds < 60 ? [.seconds] : seconds < 3600 ? [.minutes] : [.hours, .minutes]
        return Duration.seconds(seconds).formatted(.units(allowed: units, width: .narrow, zeroValueUnits: .hide, fractionalPart: .hide(rounded: .down)))
    }
}
