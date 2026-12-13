import Foundation
import Observation

/// State and actions of the Archive page: the runtime's archived chats of every
/// project (`searchEverything` with scope "archived"), a project filter and a
/// multi-selection for the bulk bar.
@MainActor
@Observable
final class ArchiveViewModel {
    /// Page size of the archived listing.
    static let pageLimit = 50

    private(set) var hits: [GlobalSearchHit] = []
    private(set) var isLoading = false
    private(set) var loadError: String?
    var projectFilter: String?
    var selection: Set<String> = []
    var showDeleteAlert = false

    var visible: [GlobalSearchHit] { ArchiveCatalog.filtered(hits, project: projectFilter) }
    var projectNames: [String] { ArchiveCatalog.projectNames(hits) }
    var selectedHits: [GlobalSearchHit] { visible.filter { selection.contains($0.id) } }

    /// The first request of a page opening re-lists on the runtime.
    func load(apiService: MokunAPIService, fresh: Bool) async {
        if hits.isEmpty { isLoading = true }
        defer { isLoading = false }
        do {
            let result = try await apiService.searchEverything(
                query: "",
                fresh: fresh,
                scope: .archived,
                kinds: [.chat],
                limit: Self.pageLimit
            )
            guard !Task.isCancelled else { return }
            hits = result.chats
            loadError = nil
            if let filter = projectFilter, !projectNames.contains(filter) { projectFilter = nil }
            selection = ArchiveCatalog.pruned(selection, to: visible)
        } catch {
            guard !Task.isCancelled else { return }
            loadError = error.localizedDescription
        }
    }

    func restore(_ targets: [GlobalSearchHit], apiService: MokunAPIService, appState: MokunAppState) {
        guard !targets.isEmpty else { return }
        Task {
            var failure: String?
            for hit in targets {
                do {
                    if !(try await apiService.setSessionArchived(id: hit.hitId, archived: false)) {
                        failure = String(localized: "save a message in this chat first")
                    }
                } catch {
                    failure = error.localizedDescription
                }
            }
            if let failure {
                appState.showToast(String(localized: "Could not update chat — \(failure)"), isError: true)
            }
            apiService.invalidateSessionsCache()
            await load(apiService: apiService, fresh: true)
        }
    }

    func deleteSelected(apiService: MokunAPIService, appState: MokunAppState) {
        let targets = selectedHits
        guard !targets.isEmpty else { return }
        Task {
            for hit in targets {
                if appState.selectedSessionId == hit.hitId { appState.selectedSessionId = nil }
                do {
                    _ = try await apiService.deleteSession(id: hit.hitId)
                } catch {
                    appState.showToast(String(localized: "Could not delete chat — \(error.localizedDescription)"), isError: true)
                }
            }
            await load(apiService: apiService, fresh: true)
        }
    }
}
