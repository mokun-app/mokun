import XCTest
@testable import Mokun

final class ChatTimelineBuilderTests: XCTestCase {
    func testARowOffersWhatTheRuntimeListedAndNothingWhileARunIsInFlight() throws {
        var row = message(id: "u1", order: 0, role: .user, text: "Hello")
        XCTAssertFalse(row.offers(.edit, generating: false))
        row.actions = ["edit", "fork", "unknown"]
        XCTAssertTrue(row.offers(.edit, generating: false))
        XCTAssertTrue(row.offers(.fork, generating: false))
        XCTAssertFalse(row.offers(.rewind, generating: false))
        XCTAssertFalse(row.offers(.edit, generating: true))
    }

    func testAnAnswerShowsOnlyTheSourcesTheRuntimeStoredOnIt() {
        let webHit = MessageCitation(url: "https://example.com/docs", title: "Docs", publishedAt: nil)
        let user = message(id: "u1", order: 0, role: .user, text: "Research this")
        let searchTool = message(id: "t1", order: 1, role: .tool, text: "web_search", citations: [webHit])
        let firstAnswer = message(
            id: "a1", order: 2, role: .assistant, text: "Here is what I found from the docs [1](<https://example.com/docs>).",
            citations: [webHit]
        )
        let editTool = message(id: "t2", order: 3, role: .tool, text: "workspace_write", citations: nil)
        let secondAnswer = message(id: "a2", order: 4, role: .assistant, text: "I updated the file.")

        let items = ChatTimelineBuilder(mode: .chat).build(messages: [
            user, searchTool, firstAnswer, editTool, secondAnswer
        ])

        let assistantPresentations = items.compactMap { item -> AssistantMessagePresentation? in
            if case .assistant(let presentation) = item { return presentation }
            return nil
        }

        XCTAssertEqual(assistantPresentations.count, 2)
        XCTAssertEqual(assistantPresentations[0].message.id, "a1")
        XCTAssertEqual(assistantPresentations[0].citations.map(\.url), ["https://example.com/docs"])
        XCTAssertTrue(assistantPresentations[0].markdownText.contains("[1](<https://example.com/docs>)"))
        XCTAssertTrue(assistantPresentations[0].copyText.contains("Sources\n[1] https://example.com/docs"))
        XCTAssertEqual(assistantPresentations[1].message.id, "a2")
        XCTAssertTrue(assistantPresentations[1].citations.isEmpty)
        XCTAssertFalse(assistantPresentations[1].markdownText.contains("https://example.com/docs"))
    }

    func testToolSourcesAreNotReHarvestedOntoAnAnswerThatLacksThem() {
        let webHit = MessageCitation(url: "https://example.com/report", title: "Report", publishedAt: nil)
        let user = message(id: "u1", order: 0, role: .user, text: "Research this")
        let research = message(id: "t1", order: 1, role: .tool, text: "deep_research", citations: [webHit])
        let answer = message(id: "a1", order: 2, role: .assistant, text: "The report says so.")

        let items = ChatTimelineBuilder(mode: .chat).build(messages: [user, research, answer])
        let answers = items.compactMap { item -> AssistantMessagePresentation? in
            if case .assistant(let presentation) = item { return presentation }
            return nil
        }

        XCTAssertTrue(answers.first?.citations.isEmpty ?? false)
    }

    func testVisualTimelineGroupsAssistantToolChainIntoConversationTurn() {
        let user = message(id: "u1", order: 0, role: .user, text: "Research this")
        let searchTool = message(id: "t1", order: 1, role: .tool, text: "web_search")
        let assistant = message(id: "a1", order: 2, role: .assistant, text: "Here is the answer.")

        let timeline = ChatTimelineBuilder(mode: .chat).build(messages: [user, searchTool, assistant])
        let visual = groupConversationTurns(timeline)

        XCTAssertEqual(visual.count, 2)
        guard case .single(.user) = visual[0] else {
            return XCTFail("Expected the user message to stay outside the assistant turn")
        }
        guard case .conversationTurn(let turn) = visual[1] else {
            return XCTFail("Expected tool and assistant blocks to render as one visual turn")
        }
        XCTAssertEqual(turn.items.map(\.id), ["work_t1", "a_a1"])
        XCTAssertEqual(turn.messageIds, ["t1", "a1"])
    }

    func testTurnFinalAssistantIdsMarkLastAssistantOfEveryTurn() {
        // Turn 1: user → assistant (a1 answers, model stops)
        // Turn 2: user → assistant plan (a2) → tool → assistant answer (a3)
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Frage 1"),
            message(id: "a1", order: 1, role: .assistant, text: "Antwort 1"),
            message(id: "u2", order: 2, role: .user, text: "Frage 2"),
            message(id: "a2", order: 3, role: .assistant, text: "Ich schaue nach."),
            message(id: "t1", order: 4, role: .tool, text: "web_search"),
            message(id: "a3", order: 5, role: .assistant, text: "Antwort 2")
        ]

        let timeline = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let visual = groupConversationTurns(timeline)
        let finalIds = turnFinalAssistantBlockIds(in: visual)

        XCTAssertEqual(
            finalIds,
            ["a_a1", "a_a3"],
            "Every turn-final answer keeps its actions row; intermediate a2 does not"
        )
        XCTAssertEqual(latestAssistantBlockId(in: visual), "a_a3")
    }

    func testManyAssistantMessagesKeepIncrementalTurnFileStatsAndResetAtNextUser() {
        var messages = [message(id: "u1", order: 0, role: .user, text: "Edit many files")]
        for index in 1...80 {
            var write = message(
                id: "t\(index)",
                order: index * 2 - 1,
                role: .tool,
                text: "workspace_write",
                toolName: "workspace_write"
            )
            write.presentation = MessagePresentation(
                kind: .tool,
                phase: .completed,
                title: "Write",
                subtitle: nil,
                summary: "Updated file",
                icon: .write,
                argsPreview: nil,
                targetPath: "file-\(index).txt",
                command: nil,
                query: nil,
                startedAt: nil,
                completedAt: nil,
                thinkingDurationMs: nil,
                additions: 1,
                deletions: 0
            )
            messages.append(write)
            messages.append(message(
                id: "a\(index)",
                order: index * 2,
                role: .assistant,
                text: "Update \(index)"
            ))
        }
        messages.append(message(id: "u2", order: 161, role: .user, text: "New turn"))
        messages.append(message(id: "a81", order: 162, role: .assistant, text: "No files changed"))

        let items = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let assistants = items.compactMap { item -> AssistantMessagePresentation? in
            guard case .assistant(let presentation) = item else { return nil }
            return presentation
        }

        XCTAssertEqual(assistants.count, 81)
        XCTAssertEqual(assistants[0].filesChanged?.fileCount, 1)
        XCTAssertEqual(assistants[0].filesChanged?.totalAdditions, 1)
        XCTAssertEqual(assistants[79].filesChanged?.fileCount, 80)
        XCTAssertEqual(assistants[79].filesChanged?.totalAdditions, 80)
        XCTAssertNil(assistants[80].filesChanged, "A new user message starts a fresh artifact turn")
    }

    func testLoneAssistantTurnUsesConversationChrome() {
        let user = message(id: "u1", order: 0, role: .user, text: "Hello")
        let assistant = message(id: "a1", order: 1, role: .assistant, text: "Hi there")
        let timeline = ChatTimelineBuilder(mode: .chat).build(messages: [user, assistant])
        let visual = groupConversationTurns(timeline)

        XCTAssertEqual(visual.count, 2)
        guard case .single(.user) = visual[0] else {
            return XCTFail("Expected user outside the turn")
        }
        guard case .conversationTurn(let turn) = visual[1] else {
            return XCTFail("Expected lone assistant to host in ConversationTurnChrome")
        }
        XCTAssertEqual(turn.items.count, 1)
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        checkpointRunId: String? = nil,
        citations: [MessageCitation]? = nil,
        toolName: String? = nil,
        toolCalls: [ToolCall]? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: nil,
            toolCalls: toolCalls,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: checkpointRunId,
            citations: citations,
            inlineWidget: nil
        )
    }
}
