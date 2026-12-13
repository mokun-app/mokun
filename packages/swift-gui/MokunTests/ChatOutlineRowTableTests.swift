import XCTest
@testable import Mokun

final class ChatOutlineRowTableTests: XCTestCase {
    func testTableMapsMessagesToTheirVisualRows() {
        var messages: [StoreMessage] = []
        for turn in 0..<3 {
            for (offset, role) in [StoreRole.user, .assistant].enumerated() {
                let order = turn * 2 + offset
                messages.append(StoreMessage(
                    id: "\(role == .user ? "u" : "a")\(turn)", order: order, role: role, text: "turn \(turn)",
                    reasoning: nil, createdAt: 1_700_000_000 + Double(order), agentId: nil, toolName: nil,
                    toolCallId: nil, toolCalls: nil, attachmentPaths: nil, documentAttachments: nil,
                    isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
                ))
            }
        }
        let blocks = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let table = ChatOutlineRowTable(blocks: blocks, loadedCount: 80)

        XCTAssertEqual(table.itemIds.count, table.estimatedHeights.count)
        XCTAssertNotNil(table.rowByMessageId["u0"])
        XCTAssertNotNil(table.rowByMessageId["a2"])
        XCTAssertLessThan(table.rowByMessageId["u0"]!, table.rowByMessageId["u2"]!)
        XCTAssertEqual(table.rowById.count, table.itemIds.count)
        XCTAssertTrue(ChatOutlineRowTable.empty.itemIds.isEmpty)
    }
}
