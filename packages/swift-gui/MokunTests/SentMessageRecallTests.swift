import XCTest
@testable import Mokun

final class SentMessageRecallTests: XCTestCase {
    private let sent = [
        SentMessageRecall.Sent(id: "u2", text: "now the legend"),
        SentMessageRecall.Sent(id: "u1", text: "tint the map")
    ]

    func testTheArrowsWalkThroughTheSentMessagesAndBackToTheEmptyField() {
        var recall = SentMessageRecall()
        XCTAssertEqual(recall.step(.older, field: "", sent: sent)?.id, "u2")
        XCTAssertEqual(recall.step(.older, field: "now the legend", sent: sent)?.id, "u1")
        XCTAssertEqual(recall.step(.older, field: "tint the map", sent: sent)?.id, "u1")
        XCTAssertEqual(recall.step(.newer, field: "tint the map", sent: sent)?.id, "u2")
        XCTAssertEqual(recall.step(.newer, field: "now the legend", sent: sent)?.text, "")
        XCTAssertFalse(recall.holds(""))
        XCTAssertNil(recall.step(.newer, field: "", sent: sent))
    }

    func testAnEditedOrOwnTextKeepsTheArrows() {
        var recall = SentMessageRecall()
        XCTAssertNil(recall.step(.older, field: "a draft", sent: sent))
        _ = recall.step(.older, field: "", sent: sent)
        XCTAssertNil(recall.step(.older, field: "now the legend!", sent: sent))
        XCTAssertNil(recall.step(.older, field: "", sent: []))
    }

    func testAPreviewIsHeldByItsWholeTextOnceThatIsThere() {
        var recall = SentMessageRecall()
        _ = recall.step(.older, field: "", sent: sent)
        recall.complete("now the legend, with every colour")
        XCTAssertTrue(recall.holds("now the legend, with every colour"))
        XCTAssertFalse(recall.holds("now the legend"))
    }

    func testOnlyOwnTextsCountNewestFirstAndARepeatOnce() {
        let messages = [
            message("u1", .user, "tint the map"), message("a1", .assistant, "Done."),
            message("u2", .user, "again "), message("u3", .user, "again"), message("u4", .user, "  ")
        ]
        XCTAssertEqual(SentMessageRecall.sent(in: messages).map(\.text), ["again", "tint the map"])
    }

    private func message(_ id: String, _ role: StoreRole, _ text: String) -> StoreMessage {
        StoreMessage(
            id: id, order: 0, role: role, text: text, reasoning: nil, createdAt: 1, agentId: nil,
            toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil, documentAttachments: nil,
            isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
    }
}
