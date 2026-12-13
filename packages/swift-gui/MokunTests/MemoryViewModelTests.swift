import XCTest
@testable import Mokun

@MainActor
final class MemoryViewModelTests: XCTestCase {
    func testCancelPendingWorkDropsSearchDebounce() async {
        let viewModel = MemoryViewModel()
        viewModel.searchText = "preferences"
        viewModel.handleSearchTextChange(apiService: .shared, appState: MokunAppState())
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(MemoryViewModel.searchDebounceMilliseconds + 80))
        XCTAssertTrue(viewModel.memories.isEmpty)
    }

    func testCancelPendingWorkAbortsLoadFlight() async {
        let viewModel = MemoryViewModel()
        viewModel.loadMemories(apiService: .shared, appState: MokunAppState(), force: true)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(80))
        // Best-effort cancel before IPC settles — must not crash.
        viewModel.cancelPendingWork()
        XCTAssertFalse(viewModel.isLoading)
    }

    private func record(_ id: String, category: String) -> MokunAPIService.MemoryRecord {
        MokunAPIService.MemoryRecord(
            id: id, workspaceHash: "w", category: category, topic: "t", content: "c",
            confidence: 1, source: "s", createdAt: 0, lastValidatedAt: 0, tags: []
        )
    }

    func testVisibleMemoriesAndCountsFollowTheSelectedCategory() {
        let viewModel = MemoryViewModel()
        viewModel.memories = [record("1", category: "style"), record("2", category: "style"), record("3", category: "build")]
        XCTAssertEqual(viewModel.visibleMemories.count, 3)
        XCTAssertEqual(viewModel.categoryCounts.map(\.key), ["style", "build"])
        viewModel.selectedCategory = "build"
        XCTAssertEqual(viewModel.visibleMemories.map(\.id), ["3"])
    }
}
