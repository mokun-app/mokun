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
        let lines = ChangedFilesList.text(files).components(separatedBy: "\n")
        XCTAssertTrue(lines.contains("file-6.txt"))
        XCTAssertFalse(lines.contains("file-7.txt"))
        XCTAssertEqual(lines.last, String(localized: "and \(2) more"))
        XCTAssertEqual(ChangedFilesList.text(["a.txt"]).components(separatedBy: "\n").last, "a.txt")
    }
}
