import MokunGUIKit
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

    func testARestoredChatThatOffersUndoIsNotAnEmptyChat() {
        var notice = message(id: "n1", order: 0, role: .system, text: "Checkpoint restored")
        let builder = ChatTimelineBuilder(mode: .code)
        XCTAssertFalse(builder.hasRealContent(builder.build(messages: [notice])))
        notice.actions = ["undoRewind"]
        XCTAssertTrue(builder.hasRealContent(builder.build(messages: [notice])))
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

    func testASystemNoticeInTheMiddleOfATurnKeepsOneTurnWithEveryToolOnce() {
        var answer = message(id: "a1", order: 4, role: .assistant, text: "Both files are read.")
        answer.turnPresentation = rail(["c1", "c2"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Read both files"),
            readRow("t1", order: 1, callId: "c1"),
            message(id: "s1", order: 2, role: .system, text: "Earlier messages were summarized."),
            readRow("t2", order: 3, callId: "c2"),
            answer
        ]

        let visual = groupConversationTurns(ChatTimelineBuilder(mode: .chat).build(messages: messages))
        let turns = conversationTurns(visual)

        XCTAssertEqual(turns.count, 1)
        XCTAssertEqual(visual.count, 2, "the question, then one turn that holds the notice")
        XCTAssertEqual(turns.first.map { shownCalls($0) }, ["c1", "c2"])
    }

    func testAMultiStepTurnWithOneRailListsEachToolOnce() throws {
        var answer = message(id: "a2", order: 4, role: .assistant, text: "Both tide tables agree.")
        answer.turnPresentation = rail(["c1", "c2"], files: ["notes/tides.md"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare the tide tables"),
            readRow("t1", order: 1, callId: "c1"),
            message(id: "a1", order: 2, role: .assistant, text: "Now the second one."),
            readRow("t2", order: 3, callId: "c2"),
            answer
        ]

        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)
        let turn = try XCTUnwrap(conversationTurns(groupConversationTurns(items)).first)

        XCTAssertEqual(shownCalls(turn), ["c1", "c2"])
        XCTAssertEqual(assistants(items).map { $0.filesChanged?.fileCount }, [nil, 1])
    }

    func testARailOnAnEarlierRowStillShowsOnceUnderTheFinalAnswer() throws {
        var early = message(id: "a1", order: 2, role: .assistant, text: "So far the north gauge is higher.")
        early.turnPresentation = rail(["c1"], files: ["notes/tides.md"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare the tide tables"),
            readRow("t1", order: 1, callId: "c1"),
            early,
            message(id: "a2", order: 3, role: .assistant, text: "Done.")
        ]

        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)
        let turns = conversationTurns(groupConversationTurns(items))

        XCTAssertEqual(turns.count, 1)
        XCTAssertEqual(turns.first.map { shownCalls($0) }, ["c1"])
        XCTAssertEqual(assistants(items).map { $0.filesChanged?.fileCount }, [nil, 1])
    }

    func testTheRunningTurnShowsTheLiveRail() throws {
        var early = message(id: "a1", order: 2, role: .assistant, text: "Looking further.")
        early.turnPresentation = rail(["c1"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare the tide tables"),
            readRow("t1", order: 1, callId: "c1"),
            early,
            readRow("t2", order: 3, callId: "c2")
        ]
        let items = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let turn = try XCTUnwrap(conversationTurns(groupConversationTurns(items)).first)

        let running = TurnRailDerivation.steps(of: turn, live: rail(["c1", "c2"]))

        XCTAssertEqual(running.compactMap(\.toolCallId), ["c1", "c2"])
        XCTAssertEqual(shownCalls(turn), ["c1"], "without a live rail the persisted one stays")
    }

    /// A stopped run leaves its rail on a tool-call row that has no answer of its own.
    func testARailOnARowWithoutTextStillShowsItsSteps() throws {
        for reasoning in [nil, "Compare the second table next."] {
            var carrier = message(id: "a1", order: 2, role: .assistant, text: "", reasoning: reasoning)
            carrier.turnPresentation = rail(["c1", "c2"])
            let messages = [
                message(id: "u1", order: 0, role: .user, text: "Compare the tide tables"),
                readRow("t1", order: 1, callId: "c1"),
                carrier,
                readRow("t2", order: 3, callId: "c2")
            ]

            let visual = groupConversationTurns(ChatTimelineBuilder(mode: .chat).build(messages: messages))
            let turns = conversationTurns(visual)

            XCTAssertEqual(turns.count, 1)
            XCTAssertEqual(turns.first.map { shownCalls($0) }, ["c1", "c2"])
            XCTAssertNil(latestAssistantBlockId(in: visual), "a rail row is no answer")
        }
    }

    func testAnAnswerBeforeARailOnlyRowKeepsItsFooterAndTheTurnsFiles() {
        var carrier = message(id: "a2", order: 4, role: .assistant, text: "")
        carrier.turnPresentation = rail(["c1", "c2"], files: ["notes/tides.md"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare the tide tables"),
            readRow("t1", order: 1, callId: "c1"),
            message(id: "a1", order: 2, role: .assistant, text: "North so far."),
            readRow("t2", order: 3, callId: "c2"),
            carrier
        ]

        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)

        XCTAssertEqual(turnFinalAssistantBlockIds(in: groupConversationTurns(items)), ["a_a1"])
        XCTAssertEqual(assistants(items).map { $0.filesChanged?.fileCount }, [1, nil])
    }

    /// A message sent into a run names no files of its own: the run's last answer lists them all, with the run's checkpoint.
    func testAMessageSentIntoARunKeepsItsFilesOnTheLastAnswer() {
        var first = message(id: "a1", order: 1, role: .assistant, text: "Beds first.")
        first.turnPresentation = rail(["c1"], files: [])
        var steered = message(id: "u2", order: 2, role: .user, text: "and the seeds")
        steered.continuesRun = true
        var last = message(id: "a2", order: 3, role: .assistant, text: "Both done.")
        last.turnPresentation = rail(["c2"], files: ["beds.ts", "seeds.ts"])
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Rename the beds", checkpointRunId: "run-beds"),
            first, steered, last,
            message(id: "u3", order: 4, role: .user, text: "thanks", checkpointRunId: "run-thanks"),
            message(id: "a3", order: 5, role: .assistant, text: "Any time.")
        ]

        let answers = assistants(ChatTimelineBuilder(mode: .code).build(messages: messages))

        XCTAssertEqual(answers.map { $0.filesChanged?.fileCount }, [nil, 2, nil])
        XCTAssertEqual(answers[1].checkpointRunId, "run-beds")
        XCTAssertEqual(answers[1].changeTurn, "run-beds")
    }

    func testARowOfATurnWithoutARailListsNoFiles() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Write the note"),
            readRow("t1", order: 1, callId: "c1"),
            message(id: "a1", order: 2, role: .assistant, text: "Written.")
        ]

        let items = ChatTimelineBuilder(mode: .code).build(messages: messages)

        XCTAssertNil(assistants(items).first?.filesChanged)
    }

    func testASystemNoticeBetweenTurnsStaysItsOwnRow() {
        var first = message(id: "a1", order: 1, role: .assistant, text: "Done.")
        first.turnPresentation = LiveTurnPresentation(turnId: "t", steps: [], startedAt: 1)
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Go"),
            first,
            message(id: "s1", order: 2, role: .system, text: "Earlier messages were summarized."),
            message(id: "a2", order: 3, role: .assistant, text: "One more thing."),
            message(id: "s2", order: 4, role: .system, text: "The list was saved."),
            message(id: "u2", order: 5, role: .user, text: "Thanks")
        ]

        let visual = groupConversationTurns(ChatTimelineBuilder(mode: .chat).build(messages: messages))

        XCTAssertEqual(visual.map(\.messageIds), [["u1"], ["a1"], ["s1"], ["a2"], ["s2"], ["u2"]])
    }

    private func rail(_ callIds: [String], files: [String] = []) -> LiveTurnPresentation {
        let steps = callIds.map { callId in
            TurnStepSnapshot(
                id: "step_\(callId)", kind: .tool, phase: .completed, title: "Read", summary: "", subtitle: nil,
                icon: .read, reasoning: nil, toolCallId: callId, toolName: "workspace_read", argsPreview: nil,
                startedAt: 1
            )
        }
        var presentation = LiveTurnPresentation(turnId: "t", steps: steps, startedAt: 1)
        if !files.isEmpty {
            presentation.filesChanged = TurnFilesChangedSummary(
                files: files.map { TurnFilesChangedFile(path: $0, displayName: $0, additions: 2, deletions: 0) },
                totalAdditions: 2 * files.count,
                totalDeletions: 0
            )
        }
        return presentation
    }

    private func readRow(_ id: String, order: Int, callId: String) -> StoreMessage {
        message(id: id, order: order, role: .tool, text: "Read", toolName: "workspace_read", toolCallId: callId)
    }

    private func conversationTurns(_ visual: [ChatVisualTimelineItem]) -> [ConversationTurnPresentation] {
        visual.compactMap { item in
            if case .conversationTurn(let turn) = item { return turn }
            return nil
        }
    }

    private func assistants(_ items: [ChatTimelineItem]) -> [AssistantMessagePresentation] {
        items.compactMap { item in
            if case .assistant(let presentation) = item { return presentation }
            return nil
        }
    }

    /// The tool calls a finished turn's rail lists.
    private func shownCalls(_ turn: ConversationTurnPresentation) -> [String] {
        TurnRailDerivation.steps(of: turn, live: nil).compactMap(\.toolCallId)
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
        toolCalls: [ToolCall]? = nil,
        toolCallId: String? = nil,
        reasoning: String? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: reasoning,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: toolCallId,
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
