import Foundation
import Observation

/// Owns the per-folder index status for `KnowledgeIndexView` (project group › Index):
/// load, a debounced reload while a pass runs, pause / resume, and rebuilding or
/// deleting the whole index.
@MainActor
@Observable
final class KnowledgeIndexViewModel {
    var status: MokunAPIService.ProjectKnowledgeStatus?
    var loadError: String?
    /// A rebuild or delete is running (the buttons wait for it).
    private(set) var isClearing = false

    private var loadTask: Task<Void, Never>?
    private var reloadTask: Task<Void, Never>?
    private var pauseTask: Task<Void, Never>?
    private var clearTask: Task<Void, Never>?

    /// Counts settle in batches; one reload per burst of progress updates.
    static let reloadDebounceMilliseconds: UInt64 = 1_500

    func cancelPendingWork() {
        loadTask?.cancel()
        reloadTask?.cancel()
        pauseTask?.cancel()
        clearTask?.cancel()
        loadTask = nil
        reloadTask = nil
        pauseTask = nil
        clearTask = nil
    }

    func load(apiService: MokunAPIService) async {
        guard apiService.isConnected else { return }
        loadTask?.cancel()
        let task = Task { [weak self] in
            do {
                let next = try await apiService.getProjectKnowledgeStatus(workspaceRoot: apiService.projectDataRoot)
                guard !Task.isCancelled else { return }
                self?.status = next
                self?.loadError = nil
            } catch {
                guard !Task.isCancelled else { return }
                self?.loadError = String(localized: "The index status is not available — connect to the Mokun runtime.")
            }
        }
        loadTask = task
        await task.value
    }

    /// Progress or a switch changed: reload once things settle.
    func scheduleReload(apiService: MokunAPIService) {
        reloadTask?.cancel()
        reloadTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: Self.reloadDebounceMilliseconds * 1_000_000)
            guard !Task.isCancelled else { return }
            await self?.load(apiService: apiService)
        }
    }

    func setPaused(_ paused: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        pauseTask?.cancel()
        pauseTask = Task { [weak self] in
            do {
                try await apiService.setFolderIndexPaused(paused)
                await self?.load(apiService: apiService)
            } catch {
                guard !Task.isCancelled else { return }
                let reason = error.localizedDescription
                appState.showToast(
                    paused
                        ? String(localized: "Could not pause indexing — \(reason)")
                        : String(localized: "Could not resume indexing — \(reason)"),
                    isError: true
                )
            }
        }
    }

    /// Delete every index row and compact the file. `rebuild` starts a full pass at once;
    /// without it indexing stays paused (the activity row then offers "Resume").
    func clearIndex(rebuild: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        guard !isClearing else { return }
        isClearing = true
        clearTask = Task { [weak self] in
            defer { self?.isClearing = false }
            do {
                let result = try await apiService.clearProjectKnowledgeIndex(rebuild: rebuild)
                if !result.success { throw APIError.serverError(String(localized: "The index could not be cleared.")) }
            } catch {
                if !Task.isCancelled {
                    let reason = error.localizedDescription
                    appState.showToast(
                        rebuild
                            ? String(localized: "Could not rebuild the index — \(reason)")
                            : String(localized: "Could not delete the index — \(reason)"),
                        isError: true
                    )
                }
            }
            await self?.load(apiService: apiService)
        }
    }
}
