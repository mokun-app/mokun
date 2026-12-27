import XCTest
@testable import Mokun

final class ToolActivityParserTests: XCTestCase {
    func testOldMessagesStillDecodeWithoutOutcome() throws {
        let json = """
        {"id":"t1","order":0,"role":"tool","text":"✓ Done","createdAt":1700000000}
        """
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertNil(message.toolOutcome)
    }

    func testARowWithoutAPresentationIsGenericAndKeepsItsRawText() {
        let message = toolMessage(id: "t1", order: 0, toolName: "workspace_read", text: "reading src/foo.ts")
        let presentation = toolActivityPresentation(for: message)
        XCTAssertEqual(presentation.title, "Tool")
        XCTAssertEqual(presentation.detail, "reading src/foo.ts")
        XCTAssertEqual(presentation.icon, presentationSymbolName(.tool))
    }

    private func toolMessage(id: String, order: Int, toolName: String, text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: .tool,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: toolName,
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
