import XCTest
import MokunGUIKit
@testable import Mokun

final class AssistantRevisionDiffPreviewTests: XCTestCase {
    private func block(previews: Int) -> ChatTimelineItem {
        let message = StoreMessage(
            id: "rev-a1", order: 1, role: .assistant, text: "Done", reasoning: nil, createdAt: 1_700_000_000,
            agentId: nil, toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil,
            documentAttachments: nil, isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        var presentation = AssistantMessagePresentation(
            message: message, precedingUserMessage: nil, citations: [], markdownText: "Done", copyText: "Done",
            footerTimestamp: "now"
        )
        presentation.diffPreviews = (0..<previews).map { index in
            let rows = (0..<50).map { _ in ToolDiffRow(before: nil, after: nil) }
            return ToolDiffPreviewData(
                id: "p\(index)", path: "src/file\(index).swift",
                hunks: [ToolDiffHunk(id: "h\(index)", header: "@@ -1 +1 @@", rows: rows)]
            )
        }
        return .assistant(presentation)
    }

    func testRevisionIsStableAndMovesWhenAPreviewIsAppended() {
        let hundred = block(previews: 100)
        XCTAssertEqual(ChatBlockRevisionIndex.revision(of: hundred), ChatBlockRevisionIndex.revision(of: block(previews: 100)))
        XCTAssertNotEqual(ChatBlockRevisionIndex.revision(of: hundred), ChatBlockRevisionIndex.revision(of: block(previews: 101)))
    }
}
