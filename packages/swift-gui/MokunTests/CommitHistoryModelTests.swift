import XCTest
@testable import Mokun

@MainActor
private final class FakeHistory: CommitHistoryReading {
    var commits: [HistoryCommit] = []
    var fails = false
    var outcome = CommitUndoOutcome.made("new")
    var onUndo: () -> Void = {}
    static let pageSize = 2

    func loadCommits(query: String, skip: Int) async throws -> HistoryPage {
        if fails { throw CancellationError() }
        let found = commits.filter { query.isEmpty || $0.title.contains(query) }.dropFirst(skip)
        return HistoryPage(repo: true, commits: Array(found.prefix(Self.pageSize)), more: found.count > Self.pageSize)
    }

    func loadCommit(_ id: String) async throws -> HistoryDetail { HistoryDetail(body: "", files: [], about: id) }

    func undoCommit(_ id: String) async -> CommitUndoOutcome {
        onUndo()
        return outcome
    }
}

@MainActor
final class CommitHistoryModelTests: XCTestCase {
    private func commit(_ id: String, unpushed: Bool = false) -> HistoryCommit {
        HistoryCommit(id: id, shortId: id, title: "Change \(id)", author: "Mira", time: 1, unpushed: unpushed)
    }

    private func loaded(_ git: FakeHistory) async -> CommitHistoryModel {
        let model = CommitHistoryModel(git: git)
        await model.reload()
        return model
    }

    private func ids(_ model: CommitHistoryModel) -> [String] { model.page?.commits.map(\.id) ?? [] }

    func testHeadingsAppearOnlyWhileSomethingIsNotPushed() async {
        let git = FakeHistory()
        git.commits = [commit("b", unpushed: true), commit("a")]
        let model = await loaded(git)
        XCTAssertEqual(model.groups.map(\.commits.count), [1, 1])
        XCTAssertNotNil(model.groups[0].title)
        git.commits = [commit("b"), commit("a")]
        await model.reload()
        XCTAssertEqual(model.groups.count, 1)
        XCTAssertNil(model.groups[0].title)
    }

    func testMorePagesStayUntilTheFirstOneChanges() async throws {
        let git = FakeHistory()
        git.commits = ["d", "c", "b", "a"].map { commit($0) }
        let model = await loaded(git)
        model.loadMore()
        try await waitUntil { self.ids(model).count == 4 }
        await model.reload()
        XCTAssertEqual(ids(model), ["d", "c", "b", "a"])
        git.commits.insert(commit("e"), at: 0)
        await model.reload()
        XCTAssertEqual(ids(model), ["e", "d"])
    }

    func testASearchThatFindsNothingEmptiesTheList() async {
        let git = FakeHistory()
        git.commits = [commit("a")]
        let model = await loaded(git)
        model.query = "zzz"
        await model.reload()
        XCTAssertEqual(ids(model), [])
        XCTAssertFalse(model.failed)
    }

    func testAFailedReadKeepsTheListOnScreen() async {
        let git = FakeHistory()
        git.commits = [commit("a")]
        let model = await loaded(git)
        git.fails = true
        await model.reload()
        XCTAssertTrue(model.failed)
        XCTAssertEqual(ids(model), ["a"])
    }

    func testAnUndoOpensTheCommitItMade() async {
        let git = FakeHistory()
        git.commits = [commit("a")]
        let model = await loaded(git)
        git.onUndo = { git.commits.insert(self.commit("new", unpushed: true), at: 0) }
        await model.undo(commit("a"))
        XCTAssertEqual(model.selected?.id, "new")
        XCTAssertNil(model.refusal)
    }

    func testARefusedUndoNamesTheFiles() async {
        let git = FakeHistory()
        git.commits = [commit("a")]
        git.outcome = .refused(reason: "conflict", files: ["src/a.ts"])
        let model = await loaded(git)
        model.selected = commit("a")
        await model.undo(commit("a"))
        XCTAssertEqual(model.refusal?.contains("src/a.ts"), true)
        model.selected = nil
        XCTAssertNil(model.refusal)
    }

    private func waitUntil(_ done: () -> Bool) async throws {
        for _ in 0..<200 where !done() { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(done())
    }
}
