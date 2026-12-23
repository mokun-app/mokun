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

    private static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Berlin")!
        return calendar
    }()
    /// 2026-03-12 09:00 in Berlin.
    private static let now = Date(timeIntervalSince1970: 1_773_302_400)

    private func record(
        _ id: String, category: String = "fact", topic: String = "Seed order", confidence: Double = 1,
        hoursAgo: Double = 0, tags: [String] = []
    ) -> MokunAPIService.MemoryRecord {
        MokunAPIService.MemoryRecord(
            id: id, workspaceHash: "w", category: category, topic: topic, content: "c",
            confidence: confidence, source: "s",
            createdAt: Self.now.addingTimeInterval(-hoursAgo * 3600).timeIntervalSince1970 * 1000,
            lastValidatedAt: 0, tags: tags
        )
    }

    private func stats(_ counts: [String: Int]) -> MokunAPIService.MemoryStats {
        MokunAPIService.MemoryStats(total: counts.values.reduce(0, +), byCategory: counts, observability: nil)
    }

    func testVisibleMemoriesFollowTheSelectedCategory() {
        let viewModel = MemoryViewModel()
        viewModel.memories = [record("1"), record("2"), record("3", category: "decision")]
        XCTAssertEqual(viewModel.visibleMemories.count, 3)
        let unfiltered = viewModel.listIdentity
        viewModel.selectCategory("decision", apiService: .shared, appState: MokunAppState())
        XCTAssertEqual(viewModel.visibleMemories.map(\.id), ["3"])
        XCTAssertEqual(viewModel.sections.flatMap(\.memories).map(\.id), ["3"])
        XCTAssertNotEqual(viewModel.listIdentity, unfiltered, "a narrowed list starts at its top")
    }

    func testCategoryChipsKeepAFixedOrderAndSkipEmptyCategories() {
        let counts = MemoryViewModel.categoryCounts(
            stats: stats(["context": 40, "style": 1, "fact": 2, "decision": 9, "preference": 0]), memories: []
        )
        XCTAssertEqual(counts.map(\.key), ["fact", "decision", "context", "style"])
        XCTAssertEqual(counts.map(\.count), [2, 9, 40, 1])
    }

    func testASelectedCategoryKeepsItsChipAtZero() {
        let counts = MemoryViewModel.categoryCounts(stats: stats(["fact": 2, "decision": 0]), memories: [], keeping: "decision")
        XCTAssertEqual(counts.map(\.key), ["fact", "decision"])
        XCTAssertEqual(counts.last?.count, 0)
    }

    func testAReadLeavesRowsOutOnlyWhenItFilledItsLimitBelowTheStoresTotal() {
        let page = MokunAPIService.MemoryListQuery()
        XCTAssertTrue(MemoryViewModel.leftRowsOut(rows: page.limit, query: page, stored: page.limit + 1))
        XCTAssertFalse(MemoryViewModel.leftRowsOut(rows: page.limit, query: page, stored: page.limit))
        // A search that matched less than a page is complete however many memories there are.
        XCTAssertFalse(MemoryViewModel.leftRowsOut(rows: 3, query: page, stored: 900))
        XCTAssertTrue(MemoryViewModel.leftRowsOut(rows: page.limit, query: page, stored: nil))
    }

    func testMemoriesGroupByCalendarDayAndKeepTheirOrder() {
        // 09:00 now: 8 hours ago is today, 10 hours ago is the evening before.
        let memories = [
            record("a", hoursAgo: 0), record("b", hoursAgo: 8), record("c", hoursAgo: 10),
            record("d", hoursAgo: 24 * 5), record("e", hoursAgo: 24 * 30)
        ]
        let sections = MemorySection.sections(memories, ranked: false, now: Self.now, calendar: Self.calendar)
        XCTAssertEqual(sections.map(\.bucket), [.today, .yesterday, .previousWeek, .older])
        XCTAssertEqual(sections.map { $0.memories.map(\.id) }, [["a", "b"], ["c"], ["d"], ["e"]])
    }

    func testSearchMatchesStayInOneUndatedSection() {
        let matches = [record("old", hoursAgo: 24 * 30), record("new")]
        let sections = MemorySection.sections(matches, ranked: true, now: Self.now, calendar: Self.calendar)
        XCTAssertEqual(sections.map(\.bucket), [nil])
        XCTAssertEqual(sections.first?.memories.map(\.id), ["old", "new"])
        XCTAssertTrue(MemorySection.sections([], ranked: true).isEmpty)
    }

    func testARowNotesOnlyWhatSetsItApart() {
        XCTAssertNil(MemoryRowText.note(record("1", confidence: 0.95)))
        XCTAssertNil(MemoryRowText.note(record("2", confidence: 0.7)))
        XCTAssertEqual(MemoryRowText.note(record("3", confidence: 0.2)), MemoryRowText.label(.low))
        XCTAssertTrue(MemoryRowText.isSummary(record("4", topic: "convention-summary")))
        XCTAssertTrue(MemoryRowText.isSummary(record("5", tags: ["compacted"])))
        XCTAssertNotEqual(MemoryRowText.note(record("6", confidence: 0.2, tags: ["compacted"])), MemoryRowText.label(.low))
    }

    func testTheOpenedRowNamesConfidenceAndEveryTag() {
        let meta = MemoryRowText.meta(record("1", confidence: 0.7, hoursAgo: 3, tags: ["garden", "seed list"]), now: Self.now)
        XCTAssertTrue(meta.contains(MemoryRowText.label(.medium)))
        XCTAssertTrue(meta.hasSuffix("#garden #seed list"))
        XCTAssertFalse(MemoryRowText.meta(record("2"), now: Self.now).hasSuffix("· "))
    }

    func testTheOutsideMarkDecodesAndIsOptional() throws {
        let wire = """
        {"id":"m1","workspaceHash":"w","category":"fact","topic":"Frost dates","content":"Mid May","confidence":0.9,
         "source":"agent","createdAt":0,"lastValidatedAt":0,"tags":[]%@}
        """
        let decode = { (extra: String) in
            try JSONDecoder().decode(MokunAPIService.MemoryRecord.self, from: Data(String(format: wire, extra).utf8))
        }
        XCTAssertEqual(try decode(",\"fromOutsideContent\":true").fromOutsideContent, true)
        XCTAssertNil(try decode("").fromOutsideContent)
    }
}
