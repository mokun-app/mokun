import AppKit
import Foundation
import MokunGUIKit
import Observation
import UniformTypeIdentifiers

/// Owns memory list load/search debounce and edit/delete/clear flights for `MemoryView`.
@MainActor
@Observable
final class MemoryViewModel {
    var memories: [MokunAPIService.MemoryRecord] = [] { didSet { recompute() } }
    var stats: MokunAPIService.MemoryStats? { didSet { recompute() } }
    var isLoading = false
    /// A read for more rows of the list already on screen.
    private(set) var isLoadingMore = false
    var searchText = ""
    var errorMessage: String?
    var deletingId: String?
    var totalCount = 0
    private(set) var selectedCategory: String? { didSet { recompute() } }
    /// Derived from `memories`, `stats` and `selectedCategory` on change, not per body pass.
    private(set) var categoryCounts: [(key: String, count: Int)] = []
    private(set) var visibleMemories: [MokunAPIService.MemoryRecord] = []
    private(set) var sections: [MemorySection] = []
    /// The store holds matching rows beyond the loaded ones.
    private(set) var hasMore = false
    /// The read behind `memories`; its search text decides whether the rows are ranked or dated.
    @ObservationIgnored private var loadedQuery = MokunAPIService.MemoryListQuery()
    /// How many rows the next read may return.
    @ObservationIgnored private var limit = MokunAPIService.MemoryListQuery.pageSize

    @ObservationIgnored private let searchDebounce = LatestTaskSlot()
    @ObservationIgnored private let loadSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()

    static let searchDebounceMilliseconds: UInt64 = 300

    /// Changes when the shown rows answer another question, not when more of them load. `sections` is
    /// rebuilt with `loadedQuery`, so a view that reads both follows it.
    var listIdentity: [String] { [loadedQuery.search, selectedCategory ?? ""] }

    func cancelPendingWork() {
        searchDebounce.cancel()
        loadSlot.cancel()
        mutations.cancelAll()
        isLoading = false
        isLoadingMore = false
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
        categoryCounts = Self.categoryCounts(stats: stats, memories: memories, keeping: selectedCategory)
        visibleMemories = selectedCategory.map { category in memories.filter { $0.category == category } } ?? memories
        sections = MemorySection.sections(visibleMemories, ranked: !loadedQuery.search.isEmpty)
    }

    /// Whether a read that returned `rows` left some out: it filled its limit and the store holds more than that.
    static func leftRowsOut(rows: Int, query: MokunAPIService.MemoryListQuery, stored: Int?) -> Bool {
        rows >= query.limit && query.limit < stored ?? .max
    }

    /// The categories that hold memories, in the fixed order of `memoryCategories` (unknown ids last), so a
    /// chip keeps its place when a count changes. `keeping` stays listed at zero: a selected chip can be undone.
    static func categoryCounts(
        stats: MokunAPIService.MemoryStats?,
        memories: [MokunAPIService.MemoryRecord],
        keeping selected: String? = nil
    ) -> [(key: String, count: Int)] {
        var counts = stats?.byCategory ?? [:]
        if counts.isEmpty { counts = Dictionary(grouping: memories, by: \.category).mapValues(\.count) }
        if let selected { counts[selected, default: 0] += 0 }
        let rank = { (key: String) in memoryCategories.firstIndex(of: key) ?? memoryCategories.count }
        return counts
            .filter { $0.value > 0 || $0.key == selected }
            .sorted { (rank($0.key), $0.key) < (rank($1.key), $1.key) }
            .map { ($0.key, $0.value) }
    }

    /// Narrows the list to one category, nil shows all. The loaded rows answer at once; when the store holds
    /// more than those, the rest is read too, so a category is never shown cut short.
    func selectCategory(_ category: String?, apiService: MokunAPIService, appState: MokunAppState) {
        let isCutShort = hasMore
        selectedCategory = category
        guard category != nil, isCutShort else { return }
        limit = totalCount
        loadMore(apiService: apiService, appState: appState)
    }

    func showMore(apiService: MokunAPIService, appState: MokunAppState) {
        limit = loadedQuery.limit + MokunAPIService.MemoryListQuery.pageSize
        loadMore(apiService: apiService, appState: appState)
    }

    private func loadMore(apiService: MokunAPIService, appState: MokunAppState) {
        loadMemories(apiService: apiService, appState: appState, force: true)
        isLoadingMore = true
    }

    /// A list that starts over reads one page, or everything while a category narrows it.
    private func resetLimit() {
        let page = MokunAPIService.MemoryListQuery.pageSize
        limit = selectedCategory == nil ? page : max(page, totalCount)
    }

    func handleSearchTextChange(apiService: MokunAPIService, appState: MokunAppState) {
        searchDebounce.start { [weak self] isCurrent in
            try? await Task.sleep(for: .milliseconds(Self.searchDebounceMilliseconds))
            guard isCurrent() else { return }
            self?.resetLimit()
            self?.loadMemories(apiService: apiService, appState: appState, force: true)
        }
    }

    func loadMemories(apiService: MokunAPIService, appState: MokunAppState, force: Bool = false) {
        loadSlot.start({ [weak self] isCurrent in
            await self?.performLoadMemories(apiService: apiService, appState: appState, force: force, isCurrent: isCurrent)
        }, finally: { [weak self] in
            self?.isLoading = false
            self?.isLoadingMore = false
        })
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
            hasMore = false
            return
        }
        let workspaceRoot = apiService.projectDataRoot
        let query = MokunAPIService.MemoryListQuery(search: searchText, limit: limit)
        errorMessage = nil

        if !force,
           apiService.memoriesCacheIsFresh(workspaceRoot: workspaceRoot, query: query),
           let cached = apiService.cachedMemories {
            apply(cached, stats: apiService.cachedMemoryStats, for: query)
            isLoading = false
            do {
                let fresh = try await apiService.refreshMemoriesCache(
                    workspaceRoot: workspaceRoot,
                    query: query
                )
                guard isCurrent() else { return }
                apply(fresh.records, stats: fresh.stats, for: query)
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
                query: query,
                force: force
            )
            guard isCurrent() else { return }
            apply(result.records, stats: result.stats, for: query)
        } catch {
            guard isCurrent() else { return }
            errorMessage = error.localizedDescription
            appState.showToast(
                String(localized: "Could not load memories — \(error.localizedDescription)"),
                isError: true
            )
        }
    }

    private func apply(
        _ records: [MokunAPIService.MemoryRecord],
        stats loaded: MokunAPIService.MemoryStats?,
        for query: MokunAPIService.MemoryListQuery
    ) {
        loadedQuery = query
        hasMore = Self.leftRowsOut(rows: records.count, query: query, stored: loaded?.total)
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
                // The category counts are the store's.
                loadMemories(apiService: apiService, appState: appState, force: true)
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
            resetLimit()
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
        resetLimit()
        apiService.invalidateMemoriesCache()
        loadMemories(apiService: apiService, appState: appState, force: true)
    }
}

/// One card of the memory list: the memories saved on the same side of a day boundary, or all matches of a
/// search in the runtime's order (a search ranks, so dates would tear its order apart).
struct MemorySection: Identifiable {
    /// nil heads the matches of a search.
    let bucket: SessionDateBucket?
    let memories: [MokunAPIService.MemoryRecord]

    var id: Int { bucket?.rawValue ?? -1 }

    static func sections(
        _ memories: [MokunAPIService.MemoryRecord],
        ranked: Bool,
        now: Date = Date(),
        calendar: Calendar = .current
    ) -> [MemorySection] {
        guard !memories.isEmpty else { return [] }
        if ranked { return [MemorySection(bucket: nil, memories: memories)] }
        return SessionDateBucket.groups(
            memories, now: now, calendar: calendar,
            isPinned: { _ in false },
            updated: { Date(timeIntervalSince1970: $0.createdAt / 1000) }
        ).map { MemorySection(bucket: $0.bucket, memories: $0.items) }
    }
}
