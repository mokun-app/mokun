import XCTest
@testable import MokunCompanion
import MokunGUIKit

/// Compaction checkpoint rows (`sessions/compaction-checkpoint.ts`): a
/// `context_compacted` system message carrying the checkpoint record.
final class CompanionCompactionDecodeTests: XCTestCase {
    private func decode(_ json: String) throws -> ChatMessage {
        try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }

    func testCompletedCheckpointRowDecodesAndIsDrawn() throws {
        let row = try decode(#"""
        {"id":"m2","order":2,"role":"system","text":"Context compacted","createdAt":1,
         "noticeKind":"context_compacted","noticeArgs":{"status":"completed"},
         "compaction":{"status":"completed","trigger":"auto","summary":"## Goal\n- ship",
                       "bridgeSource":"append-turn","boundaryOrder":1,"replacedMessages":40}}
        """#)
        XCTAssertEqual(row.text, "Context compacted")
        let checkpoint = try XCTUnwrap(row.compaction)
        XCTAssertEqual(checkpoint.status, "completed")
        XCTAssertEqual(checkpoint.boundaryOrder, 1)
        XCTAssertEqual(checkpoint.replacedMessages, 40)
        XCTAssertTrue(row.isTranscriptRow)
        let display = compactionDividerDisplay(for: checkpoint)
        XCTAssertEqual(display.summary, "## Goal\n- ship")
    }

    func testCompletedCheckpointRowDecodesDigestSections() throws {
        let row = try decode(#"""
        {"id":"m6","role":"system","text":"Context compacted · 38 messages",
         "compaction":{"status":"completed","trigger":"auto",
                       "digest":[{"heading":"Goal","items":["ship it"]},{"heading":"","items":["a.ts"],"code":true}]}}
        """#)
        let display = compactionDividerDisplay(for: try XCTUnwrap(row.compaction))
        XCTAssertTrue(display.isExpandable)
        XCTAssertEqual(display.sections.count, 2)
        XCTAssertTrue(display.sections[1].code)
        XCTAssertNil(display.summary)
    }

    func testRunningCheckpointRowDecodesWithoutSummary() throws {
        let row = try decode(#"""
        {"id":"m3","role":"system","text":"Compacting context…",
         "compaction":{"status":"running","trigger":"manual"}}
        """#)
        let checkpoint = try XCTUnwrap(row.compaction)
        XCTAssertTrue(compactionDividerDisplay(for: checkpoint).isRunning)
        XCTAssertTrue(row.isTranscriptRow)
    }

    func testOtherSystemRowsStayOffThePhoneTranscript() throws {
        let notice = try decode(#"{"id":"m4","role":"system","text":"Provider retry"}"#)
        XCTAssertNil(notice.compaction)
        XCTAssertFalse(notice.isTranscriptRow)
        let user = try decode(#"{"id":"m5","role":"user","text":"Hi"}"#)
        XCTAssertTrue(user.isTranscriptRow)
    }
}
