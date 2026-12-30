import Foundation
import XCTest
@testable import Mokun

final class TranscriptFindTests: XCTestCase {
    func testEmptyQueryReturnsNoMatches() {
        let messages = [message(id: "u1", order: 0, role: .user, text: "hello")]
        XCTAssertEqual(TranscriptFind.matchMessageIds(in: messages, query: ""), [])
        XCTAssertEqual(TranscriptFind.matchMessageIds(in: messages, query: "   "), [])
    }

    func testMatchesUserAndAssistantVisibleTextOnly() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Please find the widget"),
            message(id: "t1", order: 1, role: .tool, text: "widget dump"),
            message(id: "a1", order: 2, role: .assistant, text: "The widget is ready.")
        ]
        XCTAssertEqual(
            TranscriptFind.matchMessageIds(in: messages, query: "widget"),
            ["u1", "a1"]
        )
        XCTAssertEqual(TranscriptFind.matchMessageIds(in: messages, query: "dump"), [])
    }

    func testEveryPlaceThatHoldsTheWordsIsMarkedWhateverTheirCase() {
        let text = "Über 🌍 über, UBER"
        XCTAssertEqual(
            TranscriptFindHighlight.ranges(of: "über", in: text).map { (text as NSString).substring(with: $0) },
            ["Über", "über"]
        )
        XCTAssertEqual(TranscriptFindHighlight.ranges(of: "", in: text), [])

        let marked = TranscriptFindHighlight.marked(AttributedString("one two One"), needle: "one")
        let runs = marked.runs.filter { $0.backgroundColor != nil }.map { String(marked[$0.range].characters) }
        XCTAssertEqual(runs, ["one", "One"])
    }

    private func message(id: String, order: Int, role: StoreRole, text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: 1,
            agentId: nil,
            toolName: nil,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
    }
}
