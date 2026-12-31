import XCTest
@testable import Mokun

final class CheckpointRestoreTests: XCTestCase {
    func testARefusalWithFilesAsksInsteadOfFailing() {
        let raw: [String: Any] = ["success": false, "reason": "Changed since", "changedFiles": ["plan.txt"]]
        XCTAssertEqual(CheckpointRestoreOutcome.parse(raw, fallback: "x"), .asksAbout(["plan.txt"]))
    }

    func testAnyOtherAnswerIsDoneOrFailed() {
        XCTAssertEqual(CheckpointRestoreOutcome.parse(["success": true], fallback: "x"), .done)
        XCTAssertEqual(
            CheckpointRestoreOutcome.parse(["success": false, "reason": "A run is active"], fallback: "x"),
            .failed("A run is active")
        )
        XCTAssertEqual(CheckpointRestoreOutcome.parse(nil, fallback: "x"), .failed("x"))
    }

    func testTheListNamesAFewFilesAndCountsTheRest() {
        let files = (1...8).map { "file-\($0).txt" }
        let lines = ChangedFilesList.text(files, intro: "Changed:").components(separatedBy: "\n")
        XCTAssertTrue(lines.contains("file-6.txt"))
        XCTAssertFalse(lines.contains("file-7.txt"))
        XCTAssertEqual(lines.last, String(localized: "and \(2) more"))
        XCTAssertEqual(ChangedFilesList.text(["a.txt"], intro: "Changed:").components(separatedBy: "\n").last, "a.txt")
    }

    func testTheQuestionNamesTheFilesAndTheWayBack() throws {
        let preview = try XCTUnwrap(RewindPreview(wire: ["files": ["src/plan.txt"], "undoable": true]))
        let question = RewindPreview.question(preview)
        XCTAssertTrue(question.contains("src/plan.txt"))
        XCTAssertTrue(question.contains(String(localized: "You can undo this until you send the next message.")))

        let final = RewindPreview.question(RewindPreview(wire: ["files": ["dir/a.txt"], "undoable": false]))
        XCTAssertTrue(final.contains(String(localized: "This cannot be undone.")))
    }

    func testFilesCommittedSinceAreNamedApart() throws {
        let preview = try XCTUnwrap(RewindPreview(
            wire: ["files": ["src/plan.txt", "src/done.txt"], "committed": ["src/done.txt"], "undoable": true]
        ))
        let parts = RewindPreview.question(preview).components(separatedBy: "\n\n")
        let own = try XCTUnwrap(parts.first { $0.contains("src/plan.txt") })
        XCTAssertFalse(own.contains("src/done.txt"))
        XCTAssertTrue(parts.contains { $0.contains("src/done.txt") })
    }

    func testAnAnswerWithoutFilesIsNoPreview() {
        XCTAssertNil(RewindPreview(wire: ["error": "unknown method"]))
        XCTAssertFalse(RewindPreview.question(nil).contains(String(localized: "This cannot be undone.")))
    }

    func testOnlyTheNoticeTheRuntimeMarksOffersTheUndo() throws {
        func notice(_ actions: [String]) throws -> StoreMessage {
            let wire: [String: Any] = [
                "id": "n1", "role": "system", "text": "Checkpoint restored", "createdAt": 1, "order": 3,
                "noticeKind": "checkpoint_restored", "actions": actions
            ]
            return try JSONDecoder().decode(StoreMessage.self, from: JSONSerialization.data(withJSONObject: wire))
        }
        XCTAssertTrue(try notice(["undoRewind"]).offers(.undoRewind, generating: false))
        XCTAssertFalse(try notice(["undoRewind"]).offers(.undoRewind, generating: true))
        XCTAssertFalse(try notice([]).offers(.undoRewind, generating: false))
    }
}
