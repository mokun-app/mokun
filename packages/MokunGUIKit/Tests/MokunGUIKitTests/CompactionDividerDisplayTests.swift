import XCTest
@testable import MokunGUIKit

final class CompactionDividerDisplayTests: XCTestCase {
    func testCompletedCheckpointExposesTrimmedSummary() {
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "completed", trigger: "auto", summary: "  ## Goal\n- ship\n"))
        XCTAssertTrue(display.isExpandable)
        XCTAssertFalse(display.isRunning)
        XCTAssertFalse(display.isFailed)
        XCTAssertEqual(display.summary, "## Goal\n- ship")
        XCTAssertEqual(display.icon, "rectangle.compress.vertical")
    }

    func testCompletedCheckpointWithBlankSummaryIsNotExpandable() {
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "completed", trigger: "manual", summary: " \n "))
        XCTAssertFalse(display.isExpandable)
    }

    func testRunningCheckpointShowsSpinnerStateWithoutSummary() {
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "running", trigger: "manual", summary: "stale"))
        XCTAssertTrue(display.isRunning)
        XCTAssertFalse(display.isExpandable)
    }

    func testFailedCheckpointIsFlaggedAndOffersNoSummary() {
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "failed", trigger: "overflow", summary: "stale"))
        XCTAssertTrue(display.isFailed)
        XCTAssertFalse(display.isExpandable)
        XCTAssertEqual(display.icon, "exclamationmark.circle")
    }

    func testWireRecordDecodesWithOptionalFieldsAbsent() throws {
        let json = #"{"status":"running","trigger":"auto"}"#
        let record = try JSONDecoder().decode(CompactionCheckpointPresentation.self, from: Data(json.utf8))
        XCTAssertEqual(record.status, "running")
        XCTAssertNil(record.summary)
        XCTAssertNil(record.replacedMessages)
    }

    func testDigestSectionsWinOverSummaryAndDecodeCodeFlag() throws {
        let json = #"{"status":"completed","trigger":"auto","summary":"raw","digest":[{"heading":"Goal","items":["ship"]},{"heading":"","items":["a.ts"],"code":true},{"heading":"Empty","items":[]}]}"#
        let record = try JSONDecoder().decode(CompactionCheckpointPresentation.self, from: Data(json.utf8))
        let display = compactionDividerDisplay(for: record)
        XCTAssertTrue(display.isExpandable)
        XCTAssertNil(display.summary)
        XCTAssertEqual(display.sections.map(\.heading), ["Goal", ""])
        XCTAssertEqual(display.sections.map(\.code), [false, true])
    }

    func testOlderRuntimeWithoutDigestFallsBackToSummary() {
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "completed", trigger: "auto", summary: "bridge"))
        XCTAssertTrue(display.sections.isEmpty)
        XCTAssertEqual(display.summary, "bridge")
    }

    func testFailedCheckpointDropsDigest() {
        let digest = [CompactionDigestSection(heading: "Goal", items: ["x"])]
        let display = compactionDividerDisplay(for: CompactionCheckpointPresentation(
            status: "failed", trigger: "auto", digest: digest))
        XCTAssertTrue(display.sections.isEmpty)
        XCTAssertFalse(display.isExpandable)
    }
}
