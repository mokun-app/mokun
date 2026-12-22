import AppKit
import Foundation
import Observation
import UniformTypeIdentifiers

/// Owns memory list load/search debounce and edit/delete/clear flights for `MemoryView`.
@MainActor
@Observable
final class MemoryViewModel {
    var memories: [MokunAPIService.MemoryRecord] = [] { didSet { recompute() } }
    var stats: MokunAPIService.MemoryStats? { didSet { recompute() } }
    var isLoading = false
    var searchText = ""
    var errorMessage: String?
    var deletingId: String?
    var totalCount = 0
    var selectedCategory: String? { didSet { recompute() } }
    /// Derived from `memories`, `stats` and `selectedCategory` on change, not per body pass.
    private(set) var categoryCounts: [(key: String, count: Int)] = []
    private(set) var visibleMemories: [MokunAPIService.MemoryRecord] = []

    @ObservationIgnored private let searchDebounce = LatestTaskSlot()
    @ObservationIgnored private let loadSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()

    static let searchDebounceMilliseconds: UInt64 = 300

    func cancelPendingWork() {
        searchDebounce.cancel()
        loadSlot.cancel()
        mutations.cancelAll()
        isLoading = false
        deletingId = nil
    }

    /// Projects always have memory; the shared Mokun Chat space — the scope that names a data root but no
    /// settings root — has it only after its opt-in. Until its settings load the list is asked for anyway.
    func memoryDisabled(apiService: MokunAPIService) -> Bool { Self.isOffInSharedSpace(apiService) }

    static func isOffInSharedSpace(_ apiService: MokunAPIService) -> Bool {
        guard apiService.projectScopeRoot == nil, apiService.projectDataRoot != nil else { return false }
        return apiService.cachedSettings?.chatSpaceMemoryEnabled == false
    }

    private func recompute() {
        categoryCounts = Self.categoryCounts(stats: stats, memories: memories)
        visibleMemories = selectedCategory.map { category in memories.filter { $0.category == category } } ?? memories
    }

    static func categoryCounts(stats: MokunAPIService.MemoryStats?, memories: [MokunAPIService.MemoryRecord]) -> [(key: String, count: Int)] {
        if let byCategory = stats?.byCategory, !byCategory.isEmpty {
            return byCategory.sorted { $0.value == $1.value ? $0.key < $1.key : $0.value > $1.value }
                .map { ($0.key, $0.value) }
        }
        let grouped = Dictionary(grouping: memories, by: { $0.category })
        return grouped.map { ($0.key, $0.value.count) }.sorted { $0.count == $1.count ? $0.key < $1.key : $0.count > $1.count }
    }

    func handleSearchTextChange(apiService: MokunAPIService, appState: MokunAppState) {
        searchDebounce.start { [weak self] isCurrent in
            try? await Task.sleep(for: .milliseconds(Self.searchDebounceMilliseconds))
            guard isCurrent() else { return }
            self?.loadMemories(apiService: apiService, appState: appState, force: true)
        }
    }

    func loadMemories(apiService: MokunAPIService, appState: MokunAppState, force: Bool = false) {
        loadSlot.start({ [weak self] isCurrent in
            await self?.performLoadMemories(apiService: apiService, appState: appState, force: force, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isLoading = false })
    }

    private func performLoadMemories(
        apiService: MokunAPIService,
        appState: MokunAppState,
        force: Bool,
        isCurrent: @MainActor () -> Bool
    ) async {
        if memoryDisabled(apiService: apiService) {
            memories = []
            stats = nil
            totalCount = 0
            return
        }
        let workspaceRoot = apiService.projectDataRoot
        let search = searchText
        errorMessage = nil

        if !force,
           apiService.memoriesCacheIsFresh(workspaceRoot: workspaceRoot, search: search),
           let cached = apiService.cachedMemories {
            memories = cached
            stats = apiService.cachedMemoryStats
            totalCount = stats?.total ?? cached.count
            isLoading = false
            do {
                let fresh = try await apiService.refreshMemoriesCache(
                    workspaceRoot: workspaceRoot,
                    search: search
                )
                guard isCurrent() else { return }
                apply(fresh.records, stats: fresh.stats)
            } catch {
                guard isCurrent() else { return }
                appState.showToast(
                    String(localized: "Could not refresh memories — \(error.localizedDescription)"),
                    isError: true
                )
            }
            return
        }

        isLoading = memories.isEmpty
        do {
            let result = try await apiService.loadMemoriesCached(
                workspaceRoot: workspaceRoot,
                search: search,
                force: force
            )
            guard isCurrent() else { return }
            apply(result.records, stats: result.stats)
        } catch {
            guard isCurrent() else { return }
            errorMessage = error.localizedDescription
            appState.showToast(
                String(localized: "Could not load memories — \(error.localizedDescription)"),
                isError: true
            )
        }
    }

    private func apply(_ records: [MokunAPIService.MemoryRecord], stats loaded: MokunAPIService.MemoryStats?) {
        memories = records
        stats = loaded
        totalCount = loaded?.total ?? records.count
    }

    /// Store a memory the user wrote, then reload so the list and the category counts include it.
    /// False when it was not stored: the sheet then keeps what the user typed.
    func addMemory(_ draft: MemoryDraft, apiService: MokunAPIService, appState: MokunAppState) async -> Bool {
        do {
            _ = try await apiService.createMemory(
                category: draft.category,
                topic: draft.topic,
                content: draft.content,
                tags: draft.tags,
                workspaceRoot: apiService.projectDataRoot
            )
            apiService.invalidateMemoriesCache()
            loadMemories(apiService: apiService, appState: appState, force: true)
            return true
        } catch {
            appState.showToast(String(localized: "Could not save memory — \(error.localizedDescription)"), isError: true)
            return false
        }
    }

    /// The project's memories as Markdown, written where the user picks.
    func exportMarkdown(apiService: MokunAPIService, appState: MokunAppState) {
        let root = apiService.projectDataRoot
        Task { @MainActor in
            do {
                let export = try await apiService.exportMemories(workspaceRoot: root)
                let panel = NSSavePanel()
                panel.allowedContentTypes = [UTType(filenameExtension: "md") ?? .plainText]
                panel.nameFieldStringValue = "\(export.title).md"
                guard panel.runModal() == .OK, let url = panel.url else { return }
                try Data(export.markdown.utf8).write(to: url, options: .atomic)
                NSWorkspace.shared.activateFileViewerSelecting([url])
            } catch {
                appState.showToast(
                    String(localized: "Could not export memories — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    func saveEdit(
        _ memory: MokunAPIService.MemoryRecord,
        _ draft: MemoryDraft,
        apiService: MokunAPIService,
        appState: MokunAppState
    ) async -> Bool {
        do {
            if let updated = try await apiService.updateMemory(
                id: memory.id,
                topic: draft.topic,
                content: draft.content,
                tags: draft.tags,
                workspaceRoot: apiService.projectDataRoot
            ), let idx = memories.firstIndex(where: { $0.id == memory.id }) {
                memories[idx] = updated
                apiService.invalidateMemoriesCache()
            } else {
                apiService.invalidateMemoriesCache()
                loadMemories(apiService: apiService, appState: appState, force: true)
            }
            return true
        } catch {
            errorMessage = String(localized: "Save failed: \(error.localizedDescription)")
            appState.showToast(String(localized: "Could not save memory — \(error.localizedDescription)"), isError: true)
            return false
        }
    }

    func deleteMemory(
        _ memory: MokunAPIService.MemoryRecord,
        apiService: MokunAPIService,
        appState: MokunAppState
    ) {
        mutations.enqueue { [weak self] in
            guard let self else { return }
            deletingId = memory.id
            defer { deletingId = nil }
            do {
                _ = try await apiService.deleteMemory(id: memory.id, workspaceRoot: apiService.projectDataRoot)
                memories.removeAll { $0.id == memory.id }
                totalCount = max(0, totalCount - 1)
                apiService.invalidateMemoriesCache()
            } catch {
                guard !Task.isCancelled else { return }
                errorMessage = String(localized: "Delete failed: \(error.localizedDescription)")
                appState.showToast(
                    String(localized: "Could not delete memory — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    func clearAll(apiService: MokunAPIService, appState: MokunAppState) {
        mutations.enqueue { [weak self] in
            guard let self else { return }
            let previousMemories = memories
            let previousTotal = totalCount
            let previousCategory = selectedCategory
            let previousSearch = searchText
            let workspaceRoot = apiService.projectDataRoot
            memories = []
            totalCount = 0
            selectedCategory = nil
            searchText = ""
            stats = nil
            do {
                _ = try await apiService.clearMemories(workspaceRoot: workspaceRoot)
                apiService.invalidateMemoriesCache()
                loadMemories(apiService: apiService, appState: appState, force: true)
            } catch {
                memories = previousMemories
                totalCount = previousTotal
                selectedCategory = previousCategory
                searchText = previousSearch
                guard !Task.isCancelled else { return }
                errorMessage = String(localized: "Clear failed: \(error.localizedDescription)")
                appState.showToast(
                    String(localized: "Could not clear memories — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    func resetForWorkspaceChange(apiService: MokunAPIService, appState: MokunAppState) {
        selectedCategory = nil
        apiService.invalidateMemoriesCache()
        loadMemories(apiService: apiService, appState: appState, force: true)
    }
}
