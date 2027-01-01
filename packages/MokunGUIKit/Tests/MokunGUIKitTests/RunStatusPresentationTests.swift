import XCTest
@testable import MokunGUIKit

final class TodoProgressPresentationTests: XCTestCase {
    func testListCountsCompletedAndFindsActiveItem() {
        let p = TodoProgressPresentation(statuses: ["completed", "in_progress", "pending", "cancelled"])
        XCTAssertEqual(p.statuses, ["completed", "in_progress", "pending", "cancelled"])
        XCTAssertEqual(p.progressLabel, "1/3")
        XCTAssertEqual(p.activeIndex, 1)
        XCTAssertFalse(p.allDone)
    }

    func testFinishedPlanStaysFinished() {
        let p = TodoProgressPresentation(statuses: ["completed", "completed", "completed"])
        XCTAssertEqual(p.statuses, ["completed", "completed", "completed"])
        XCTAssertEqual(p.progressLabel, "3/3")
        XCTAssertNil(p.activeIndex)
        XCTAssertTrue(p.allDone)
    }

    func testSettledListIsAllDone() {
        let p = TodoProgressPresentation(statuses: ["completed", "cancelled"])
        XCTAssertEqual(p.countedStatuses, ["completed"])
        XCTAssertTrue(p.allDone)
        XCTAssertEqual(p.progressLabel, "1/1")
    }

    func testEmptyListIsNeverDone() {
        let p = TodoProgressPresentation(statuses: [])
        XCTAssertFalse(p.allDone)
        XCTAssertEqual(p.progressLabel, "0/0")
    }

    func testPriorSubmitPlanIsNeverTheStepInPlay() {
        let p = TodoProgressPresentation(
            statuses: ["completed", "in_progress", "pending"], current: [false, false, false])
        XCTAssertEqual(p.statuses, ["completed", "pending", "pending"])
        XCTAssertNil(p.activeIndex)
        XCTAssertFalse(p.allDone, "an unfinished earlier plan stays unfinished")
        XCTAssertEqual(p.progressLabel, "1/3")
    }

    func testCurrentItemsKeepTheirStatusBesideAPriorOne() {
        let p = TodoProgressPresentation(
            statuses: ["in_progress", "in_progress"], current: [false, true])
        XCTAssertEqual(p.statuses, ["pending", "in_progress"])
        XCTAssertEqual(p.activeIndex, 1)
    }
}

final class ContextUsagePresentationTests: XCTestCase {
    func testUnknownWindowHasNoMeter() {
        XCTAssertNil(ContextUsagePresentation(usedTokens: 100, limitTokens: 0))
        XCTAssertNil(ContextUsagePresentation(usedTokens: 100, limitTokens: nil))
    }

    func testAssumedWindowFollowsTheRuntimeSourceOnly() throws {
        XCTAssertTrue(try XCTUnwrap(ContextUsagePresentation(usedTokens: 1, limitTokens: 65_536, windowSource: "assumed")).windowAssumed)
        XCTAssertFalse(try XCTUnwrap(ContextUsagePresentation(usedTokens: 1, limitTokens: 160_000, windowSource: "discovered")).windowAssumed)
        // Older runtimes send no source: not a warning.
        XCTAssertFalse(try XCTUnwrap(ContextUsagePresentation(usedTokens: 1, limitTokens: 65_536)).windowAssumed)
    }

    func testLevelsAndLabels() throws {
        let low = try XCTUnwrap(ContextUsagePresentation(usedTokens: 12_300, limitTokens: 122_880))
        XCTAssertEqual(low.level, .normal)
        XCTAssertEqual(low.percent, 10)
        XCTAssertEqual(low.compactLabel, "12.3k / 122.9k")

    }

    func testLevelComesFromTheRuntimeNotFromOccupancy() {
        XCTAssertEqual(ContextUsagePresentation(usedTokens: 90, limitTokens: 100, usageLevel: "elevated")?.level, .elevated)
        XCTAssertEqual(ContextUsagePresentation(usedTokens: 10, limitTokens: 100, usageLevel: "critical")?.level, .critical)
        // An older runtime sends no level: the client never derives one.
        XCTAssertEqual(ContextUsagePresentation(usedTokens: 99, limitTokens: 100)?.level, .normal)
        XCTAssertEqual(ContextUsagePresentation.Level(wire: "unheard-of"), .normal)
    }

    func testCompactTokensPromotesToMillionsAtTheRoundingBoundary() {
        XCTAssertEqual(ContextUsagePresentation.compactTokens(999), "999")
        XCTAssertEqual(ContextUsagePresentation.compactTokens(999_949), "999.9k")
        XCTAssertEqual(ContextUsagePresentation.compactTokens(999_950), "1.0M")
        XCTAssertEqual(ContextUsagePresentation.compactTokens(999_999), "1.0M")
        XCTAssertEqual(ContextUsagePresentation.compactTokens(1_300_000), "1.3M")
    }

    func testOverflowClampsFraction() {
        let p = ContextUsagePresentation(usedTokens: 300, limitTokens: 100)
        XCTAssertEqual(p?.fraction, 1)
        XCTAssertEqual(p?.percent, 100)
        XCTAssertEqual(ContextUsagePresentation.compactTokens(1_500_000), "1.5M")
        XCTAssertEqual(ContextUsagePresentation.compactTokens(999), "999")
    }
}

final class GenerationNoticePresentationTests: EnglishUITestCase {
    func testHiddenWhileGeneratingOrOutsideTerminalPhases() {
        XCTAssertNil(GenerationNoticePresentation(phase: "failed", notice: "x", generating: true))
        XCTAssertNil(GenerationNoticePresentation(phase: "idle", notice: "x", generating: false))
        XCTAssertNil(GenerationNoticePresentation(phase: nil, notice: nil, generating: false))
    }

    func testHumanizedRuntimeNoticeSplitsIntoTitleAndDetail() throws {
        let p = try XCTUnwrap(GenerationNoticePresentation(
            phase: "failed",
            notice: "Error: Out of credits: The selected provider has no remaining token balance.",
            generating: false
        ))
        XCTAssertEqual(p.kind, .failed)
        XCTAssertEqual(p.title, "Out of credits")
        XCTAssertEqual(p.detail, "The selected provider has no remaining token balance.")
    }

    func testRawBodyStaysDetailUnderGenericTitle() throws {
        let p = try XCTUnwrap(GenerationNoticePresentation(
            phase: "failed",
            notice: #"Provider request failed with 402: {"error":{"message":"x"}}"#,
            generating: false
        ))
        XCTAssertEqual(p.title, "Response failed")
        XCTAssertEqual(p.detail, #"Provider request failed with 402: {"error":{"message":"x"}}"#)
    }

    func testStoppedByUserIsTitleOnly() throws {
        let p = try XCTUnwrap(GenerationNoticePresentation(phase: "stopped", notice: "Stopped by user", generating: false))
        XCTAssertEqual(p.kind, .stopped)
        XCTAssertEqual(p.title, "Stopped by user")
        XCTAssertNil(p.detail)

        let bare = try XCTUnwrap(GenerationNoticePresentation(phase: "stopped", notice: nil, generating: false))
        XCTAssertEqual(bare.title, "Stopped")
    }
}

final class FailureNoticeRowTests: EnglishUITestCase {
    private struct Row {
        var role: String
        var kind: String? = nil
        var text: String
        var args: FailureNoticeArgs? = nil
    }

    private func turnRow(_ rows: [Row]) -> FailureNoticeRow? {
        FailureNoticeRow.ofTurn(rows, isUser: { $0.role == "user" }) {
            FailureNoticeRow(noticeKind: $0.kind, text: $0.text, args: $0.args)
        }
    }

    private func live(_ row: FailureNoticeRow?, phase: String = "failed", notice: String?) -> GenerationNoticePresentation? {
        GenerationNoticePresentation.live(phase: phase, notice: notice, generating: false, row: row)
    }

    func testArgsDecodeAndIgnoreTheOtherArgsOfTheNotice() throws {
        let args = try JSONDecoder().decode(FailureNoticeArgs.self, from: Data(#"""
        {"errorKind":"provider_unreachable","detail":"x","title":"Server not reachable",
         "summary":"Start it and try again.","icon":"offline","remedy":"open_providers"}
        """#.utf8))
        XCTAssertEqual(args, FailureNoticeArgs(
            title: "Server not reachable", summary: "Start it and try again.", icon: "offline"))
        let other = try JSONDecoder().decode(FailureNoticeArgs.self, from: Data(#"{"title":3,"port":8}"#.utf8))
        XCTAssertEqual(other, FailureNoticeArgs())
    }

    func testTheRowOfTheLastTurnWins() throws {
        let old = Row(role: "system", kind: "run_failed", text: "old", args: FailureNoticeArgs(title: "Old"))
        let user = Row(role: "user", text: "try again")
        let new = Row(role: "system", kind: "compaction_failed", text: "new", args: FailureNoticeArgs(title: "New"))
        let info = Row(role: "system", kind: "resuming", text: "Resuming")
        XCTAssertEqual(turnRow([old, user, new, info])?.args?.title, "New")
        XCTAssertNil(turnRow([old, user, info]))
    }

    func testTheRowTitleSummaryAndIconAreShownAsTheyAre() throws {
        let row = FailureNoticeRow(noticeKind: "run_failed", text: "Model: gone", args: FailureNoticeArgs(
            title: "Model unloaded", summary: "Load it: then retry.", icon: "unloaded"))
        let p = try XCTUnwrap(live(row, notice: "Other: words"))
        XCTAssertEqual(p.title, "Model unloaded")
        XCTAssertEqual(p.detail, "Load it: then retry.")
        XCTAssertEqual(p.symbolName, "bolt.slash")
    }

    func testWithoutATitleTheTextStaysUnsplit() throws {
        let row = FailureNoticeRow(noticeKind: "run_failed", text: "Rate limited: Wait a moment.", args: nil)
        let fromRow = try XCTUnwrap(live(row, notice: nil))
        XCTAssertEqual(fromRow.title, "Rate limited: Wait a moment.")
        XCTAssertNil(fromRow.detail)
        XCTAssertEqual(fromRow.symbolName, "exclamationmark.circle")
        XCTAssertEqual(live(nil, notice: "Quota: used up")?.title, "Quota: used up")
        XCTAssertEqual(live(nil, notice: "  ")?.title, "Response failed")
    }

    func testAStoppedRunIgnoresTheRow() throws {
        let row = FailureNoticeRow(noticeKind: "run_failed", text: "x", args: FailureNoticeArgs(title: "Failed"))
        let p = try XCTUnwrap(live(row, phase: "stopped", notice: "Stopped by user"))
        XCTAssertEqual(p.title, "Stopped by user")
        XCTAssertEqual(p.symbolName, "stop.circle")
    }
}
