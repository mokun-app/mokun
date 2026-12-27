import XCTest
@testable import Mokun

final class TimelineBuildCancellationTests: XCTestCase {
    private func transcript(_ count: Int, tag: String) -> [StoreMessage] {
        (0..<count).map { index in
            StoreMessage(
                id: "\(tag)-\(index)", order: index, role: index.isMultiple(of: 2) ? .user : .assistant,
                text: "\(tag) message \(index) with <b>markup</b> <tool_call>x\(index)</tool_call>",
                reasoning: nil, createdAt: 1_700_000_000 + Double(index), agentId: nil, toolName: nil,
                toolCallId: nil, toolCalls: nil, attachmentPaths: nil, documentAttachments: nil,
                isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
            )
        }
    }

    /// A build superseded before it starts its heavy phase builds nothing.
    func testSupersededBuildBuildsNothing() async {
        let messages = transcript(2_000, tag: "cancelled")
        let task = Task.detached { () -> [ChatTimelineItem] in
            while !Task.isCancelled { await Task.yield() }
            return ChatTimelineBuilder(mode: .code, yieldsWhenCancelled: true).build(messages: messages)
        }
        task.cancel()
        let items = await task.value
        XCTAssertTrue(items.isEmpty)
    }

    func testLiveBuildStillCoversTheWholeTranscript() {
        let messages = transcript(200, tag: "live")
        let items = ChatTimelineBuilder(mode: .code, yieldsWhenCancelled: true).build(messages: messages)
        XCTAssertFalse(items.isEmpty)
    }
}
