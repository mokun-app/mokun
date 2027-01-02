import MokunGUIKit
import XCTest
@testable import Mokun

final class DiffStatsPlaneHydrationTests: XCTestCase {
    func testEveryWriteHydratesRepeatedPathsIncluded() {
        let messages = [
            write(id: "t1", order: 1, path: "src/a.txt"),
            write(id: "t2", order: 2, path: " src/a.txt "),
            write(id: "t3", order: 3, path: nil),
            write(id: "t4", order: 4, path: nil),
            write(id: "t5", order: 5, path: "src/b.txt"),
        ]
        let sources = DiffStatsPlane.hydrationSources(in: messages, lowerOrder: 0, upperOrder: 10)
        XCTAssertEqual(sources.map(\.messageId), ["t1", "t2", "t3", "t4", "t5"])
        XCTAssertEqual(sources.map(\.pathHint), ["src/a.txt", "src/a.txt", nil, nil, "src/b.txt"])
    }

    func testAFileWithoutANetChangeShowsEveryWriteNotOnlyTheFirst() {
        func preview(_ id: String, _ path: String) -> ToolDiffPreviewData {
            ToolDiffPreviewData(id: id, path: path, hunks: [])
        }
        let shown = DiffApplyPlane.previews(
            ofRun: [preview("net", "src/a.txt")],
            ofSteps: [preview("old", "src/a.txt"), preview("draft", "src/b.txt"), preview("final", "src/b.txt")],
            seeds: [preview("draft", "src/b.txt"), preview("held", "src/c.txt")]
        )
        XCTAssertEqual(shown.map(\.id), ["net", "draft", "final", "held"])
    }

    func testNonWriteToolsAreNotWriteTargets() {
        let read = write(id: "r", order: 1, path: "src/a.txt", toolName: "workspace_read", icon: .read)
        XCTAssertNil(DiffStatsPlane.writeTarget(of: read))
    }

    private func write(id: String, order: Int, path: String?, toolName: String = "workspace_write", icon: PresentationIcon = .write) -> StoreMessage {
        var message = StoreMessage(
            id: id, order: order, role: .tool, text: "", reasoning: nil,
            createdAt: 1_700_000_000, agentId: nil, toolName: toolName,
            toolCallId: nil, toolCalls: nil, attachmentPaths: nil, documentAttachments: nil,
            isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        message.presentation = MessagePresentation(
            kind: .tool, phase: .completed, title: "Write", subtitle: nil, summary: "Updated",
            icon: icon, argsPreview: nil, targetPath: path, command: nil, query: nil,
            startedAt: nil, completedAt: nil, thinkingDurationMs: nil,
            additions: 1, deletions: 0
        )
        message.presentation?.countsInDiff = icon == .write ? true : nil
        return message
    }
}
