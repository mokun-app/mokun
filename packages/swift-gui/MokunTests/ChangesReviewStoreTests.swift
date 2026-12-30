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
        store.open(.init(summary: summary, applyModel: DiffApplyViewModel()), in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
        XCTAssertFalse(store.isOpen(for: "b"))
        store.close(in: "a")
        store.reopen(in: "a")
        XCTAssertTrue(store.isOpen(for: "a"))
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
}
