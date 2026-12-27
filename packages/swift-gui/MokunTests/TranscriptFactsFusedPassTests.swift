import MokunGUIKit
import XCTest
@testable import Mokun

final class TranscriptFactsFusedPassTests: XCTestCase {
    private func fixture(count: Int) -> [StoreMessage] {
        (0..<count).map { index in
            let role: StoreRole = index % 5 == 0 ? .user : (index % 5 == 4 ? .assistant : .tool)
            let toolNames = ["read_file", "Shell_run", "update_todo_list", "write_file"]
            return StoreMessage(
                id: "f\(index)", order: index, role: role, text: "row \(index)", reasoning: nil,
                createdAt: 1_700_000_000 + Double(index), agentId: nil,
                toolName: role == .tool ? toolNames[index % toolNames.count] : nil,
                toolCallId: nil, toolCalls: nil, attachmentPaths: index % 7 == 0 ? ["/tmp/a\(index).png"] : nil,
                documentAttachments: nil, isError: index % 11 == 0 ? true : nil, checkpointRunId: nil,
                citations: index % 3 == 0
                    ? [MessageCitation(url: "https://example.com/p\(index % 40)", title: "P", publishedAt: nil)]
                    : nil,
                inlineWidget: nil
            )
        }
    }

    func testFusedPassEqualsTheSeparateScansOnTwoThousandRows() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.messages = fixture(count: 2_000)
        state.todos = []
        let facts = TranscriptFacts(state)

        XCTAssertEqual(facts.messageCount, 2_000)
        XCTAssertTrue(facts.hasUserMessage)
        XCTAssertTrue(facts.hasConversation)
        XCTAssertEqual(facts.hasShellToolRows, InspectorTab.transcriptHasShellRows(state.messages))
        XCTAssertEqual(facts.sourceCount, ChatOverviewSources.collect(from: state.messages).count)
        XCTAssertEqual(facts.planLooksUnsynced, todoPlanLooksUnsynced(messages: state.messages, todos: state.todos))
        XCTAssertEqual(facts.catalogFingerprint, ArtifactCatalog.transcriptFingerprint(of: state))
        XCTAssertEqual(
            facts.lastAssistantHasTurnPresentation,
            state.messages.last(where: { $0.role == .assistant })?.turnPresentation != nil
        )
        let newest = state.messages.last { $0.isUser }!.createdAt
        XCTAssertEqual(facts.latestUserTurnMillis, newest * 1000)
    }

    func testPlanUnsyncedIgnoredWhenTodosExist() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.messages = fixture(count: 40)
        XCTAssertEqual(TranscriptFacts(state).planLooksUnsynced, todoPlanLooksUnsynced(messages: state.messages, todos: state.todos))
    }
}
