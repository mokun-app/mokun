import MokunGUIKit
import XCTest
@testable import Mokun

@MainActor
final class ChangesReviewStoreTests: XCTestCase {
    private func place(_ number: Int, in path: String = "src/tint.ts", _ kind: ToolDiffLine.Kind = .added) -> ChangeLine {
        ChangeLine(path: path, line: ToolDiffLine(number: number, text: "let hue = \(number)", kind: kind))
    }

    private func write(_ text: String, at place: ChangeLine, in store: ChangesReviewStore, chat: String) {
        store.beginComment(at: place, in: chat)
        store.draft(at: place, in: chat)?.text = text
        store.addComment(at: place, in: chat)
    }

    func testACommentWaitsForItsOwnChatsMessage() {
        let store = ChangesReviewStore()
        write("Shorter way round ", at: place(4), in: store, chat: "a")
        XCTAssertNil(store.draft(at: place(4), in: "a"))
        XCTAssertEqual(store.comments(in: "a").map(\.text), ["Shorter way round"])
        XCTAssertTrue(store.takeComments(in: "b").isEmpty)
        XCTAssertEqual(store.takeComments(in: "a").count, 1)
        XCTAssertTrue(store.comments(in: "a").isEmpty)
    }

    func testToggleShowsTheUncommittedFilesWithoutAnAnswerThatChangedAny() {
        let store = ChangesReviewStore()
        store.toggle(in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertEqual(store.scope(for: "a"), .uncommitted)
        store.show(.commits, in: "a")
        store.toggle(in: "a")
        XCTAssertFalse(store.isOpen(for: "a"))
        store.toggle(in: "a")
        XCTAssertEqual(store.scope(for: "a"), .commits)
    }

    func testAnEmptyCommentStaysOpen() {
        let store = ChangesReviewStore()
        write("  ", at: place(4), in: store, chat: "a")
        XCTAssertNotNil(store.draft(at: place(4), in: "a"))
        XCTAssertTrue(store.comments(in: "a").isEmpty)
        store.cancelComment(at: place(4), in: "a")
        XCTAssertNil(store.draft(at: place(4), in: "a"))
    }

    func testAMessageThatDidNotGoGivesItsCommentsBackFirst() {
        let store = ChangesReviewStore()
        write("one", at: place(1), in: store, chat: "a")
        let taken = store.takeComments(in: "a")
        write("two", at: place(2), in: store, chat: "a")
        store.giveBack(taken, to: "a")
        XCTAssertEqual(store.comments(in: "a").map(\.text), ["one", "two"])
    }

    func testTheChipNamesTheFileWhenThereIsOne() {
        let store = ChangesReviewStore()
        write("one", at: place(1), in: store, chat: "a")
        XCTAssertEqual(ChangeComment.summary(store.comments(in: "a")), "1 comment on tint.ts")
        write("two", at: place(2), in: store, chat: "a")
        XCTAssertEqual(ChangeComment.summary(store.comments(in: "a")), "2 comments on tint.ts")
        write("three", at: place(9, in: "src/zoom.ts"), in: store, chat: "a")
        XCTAssertEqual(ChangeComment.summary(store.comments(in: "a")), "3 comments")
    }

    func testTheWireNamesThePlaceAndTheLine() {
        let comment = ChangeComment(place: place(7, .removed), text: "Why gone?")
        XCTAssertEqual(comment.payload as NSDictionary, [
            "path": "src/tint.ts", "line": 7, "kind": "removed", "code": "let hue = 7", "text": "Why gone?"
        ])
    }

    func testAnUnchangedLineIsOnePlaceWithItsNewNumber() throws {
        let diff = "--- a/a.txt\n+++ b/a.txt\n@@ -5,2 +8,3 @@\n keep\n+new\n last"
        let hunk = try XCTUnwrap(ToolDiffPreviewData.parse(toolName: "workspace_edit", text: diff)?.hunks.first)
        XCTAssertEqual(hunk.unifiedLines.map(\.line.number), [8, 9, 10])
        XCTAssertEqual(hunk.rows.flatMap(\.commentLines), hunk.unifiedLines.map(\.line))
    }

    func testAReviewClosesAndComesBackPerChat() {
        let store = ChangesReviewStore()
        store.reopen(in: "a")
        XCTAssertFalse(store.isOpen(for: "a"))
        let summary = TurnFilesChangedSummary(files: [], totalAdditions: 0, totalDeletions: 0)
        store.open(.init(turn: "run-1", summary: summary, applyModel: DiffApplyViewModel()), in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertFalse(store.isOpen(for: "b"))
        store.close(in: "a")
        store.reopen(in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
    }

    private func note(_ turn: String, in store: ChangesReviewStore) {
        let file = TurnFilesChangedFile(path: "src/\(turn).ts", displayName: "\(turn).ts", additions: 1, deletions: 0)
        store.noteLatest(turn: turn, summary: .init(files: [file], totalAdditions: 1), in: "a") { DiffApplyViewModel() }
    }

    private func open(_ turn: String, in store: ChangesReviewStore) {
        store.open(.init(turn: turn, summary: .init(), applyModel: DiffApplyViewModel()), in: "a")
    }

    func testTheReviewOfTheNewestChangesMovesOnToTheNextOnes() {
        let store = ChangesReviewStore()
        note("run-1", in: store)
        open("run-1", in: store)
        note("run-2", in: store)
        XCTAssertEqual(store.review(for: "a")?.turn, "run-2")
        XCTAssertFalse(store.showsEarlier(in: "a"))
    }

    func testAnEarlierAnswersReviewStaysUntilTheLatestIsAskedFor() {
        let store = ChangesReviewStore()
        note("run-1", in: store)
        note("run-2", in: store)
        open("run-1", in: store)
        note("run-3", in: store)
        XCTAssertEqual(store.review(for: "a")?.turn, "run-1")
        XCTAssertTrue(store.showsEarlier(in: "a"))
        store.showLatest(in: "a")
        XCTAssertEqual(store.review(for: "a")?.turn, "run-3")
    }

    func testAWaitingCommentKeepsTheReviewItWasWrittenOn() {
        let store = ChangesReviewStore()
        note("run-1", in: store)
        open("run-1", in: store)
        write("Shorter", at: place(4), in: store, chat: "a")
        note("run-2", in: store)
        XCTAssertEqual(store.review(for: "a")?.turn, "run-1")
        XCTAssertTrue(store.showsEarlier(in: "a"))
        _ = store.takeComments(in: "a")
        note("run-3", in: store)
        XCTAssertEqual(store.review(for: "a")?.turn, "run-3")
    }

    func testUndoneFilesShowInEveryViewOfTheRun() {
        let card = DiffApplyViewModel(), review = DiffApplyViewModel(), other = DiffApplyViewModel()
        let run = UUID().uuidString
        card.configure(checkpointRunId: run, seedPreviews: [], hydrationSources: [])
        review.configure(checkpointRunId: run, seedPreviews: [], hydrationSources: [])
        other.configure(checkpointRunId: UUID().uuidString, seedPreviews: [], hydrationSources: [])
        UndoneFiles.shared[run].insert("a.txt")
        XCTAssertEqual(card.revertedPaths, ["a.txt"])
        XCTAssertEqual(review.revertedPaths, ["a.txt"])
        XCTAssertTrue(other.revertedPaths.isEmpty)
    }

    func testADiscardedFileCountsAsGoneButNotAsRedoable() {
        let card = DiffApplyViewModel()
        let run = UUID().uuidString
        card.configure(checkpointRunId: run, seedPreviews: [], hydrationSources: [])
        UndoneFiles.shared[run].insert("a.txt")
        UndoneFiles.shared.load(UndoneRunFiles(paths: [], discarded: ["b.txt"]), of: run)
        XCTAssertEqual(card.revertedPaths, ["a.txt", "b.txt"])
        XCTAssertEqual(card.discardedPaths, ["b.txt"])
        UndoneFiles.shared.load(UndoneRunFiles(paths: [], discarded: []), of: run)
        XCTAssertEqual(card.revertedPaths, ["a.txt"], "written again since")
    }

    func testTheColumnStandsAtTheAskedForUncommittedFileUntilTheAnswerIsShown() {
        let store = ChangesReviewStore()
        store.openUncommitted(at: "src/tint.ts", in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertEqual(store.scope(for: "a"), .uncommitted)
        XCTAssertEqual(store.shownUncommitted(in: "a")?.path, "src/tint.ts")
        store.show(.answer, in: "a")
        XCTAssertNil(store.shownUncommitted(in: "a"))
        XCTAssertNil(store.shownUncommitted(in: "b"))
    }

    func testTheCommitsOpenWithoutAnyChanges() {
        let store = ChangesReviewStore()
        store.openCommits(in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertEqual(store.scope(for: "a"), .commits)
        XCTAssertFalse(store.isOpen(for: "b"))
    }

    func testTheAnswerSideStartsAtTheNewestChanges() {
        let store = ChangesReviewStore()
        store.noteLatest(turn: "t1", summary: TurnFilesChangedSummary(files: []), in: "a") { DiffApplyViewModel() }
        store.openUncommitted(at: nil, in: "a")
        XCTAssertNil(store.review(for: "a"))
        store.show(.answer, in: "a")
        XCTAssertEqual(store.review(for: "a")?.turn, "t1")
    }

    func testACommentsChipOpensTheUncommittedSideAgain() {
        let store = ChangesReviewStore()
        store.openUncommitted(at: "src/tint.ts", in: "a")
        store.close(in: "a")
        store.reopen(in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertEqual(store.scope(for: "a"), .uncommitted)
    }
}
