import MokunGUIKit
import XCTest
import SwiftUI
@testable import Mokun

/// Records that an observation fired; `onChange` runs synchronously on the mutating thread.
private final class EdgeFlag: @unchecked Sendable {
    private(set) var fired = false
    func fire() { fired = true }
}

@MainActor
final class ChatHistoryIsolationTests: XCTestCase {
    func testToolMessageIndexLookup() {
        let index = ChatToolMessageIndex.build(from: [
            message(id: "m1", order: 1, role: .tool, text: "ok", toolName: "shell_exec", toolCallId: "c1"),
            message(id: "m2", order: 2, role: .tool, text: "ok", toolName: "shell_exec", toolCallId: "c2")
        ])
        XCTAssertEqual(index.message(forToolCallId: "c1")?.id, "m1")
        XCTAssertEqual(index.message(forToolCallId: "c2")?.id, "m2")
        XCTAssertNil(index.message(forToolCallId: "missing"))
    }

    private func sharedKey(
        mode: MokunSurfaceMode = .code,
        blocksReady: Bool = true,
        settling: String? = nil,
        generating: Bool = true,
        session: ChatSessionFacts = ChatSessionFacts()
    ) -> ChatHistoryRenderKey {
        ChatHistoryRenderKey(
            surfaceMode: mode,
            hasRealContent: true,
            blocksReady: blocksReady,
            settlingAssistantId: settling,
            isGenerating: generating,
            session: session
        )
    }

    func testHistoryRenderKeyMovesOnlyWithTheValuesEveryRowShares() {
        let base = sharedKey()
        XCTAssertEqual(base, sharedKey())
        // The frozen host must repaint when the switched-in session's blocks land.
        XCTAssertNotEqual(base, sharedKey(blocksReady: false))
        XCTAssertNotEqual(base, sharedKey(mode: .chat))
        XCTAssertNotEqual(base, sharedKey(settling: "a1"))
        XCTAssertNotEqual(base, sharedKey(generating: false))
        var facts = ChatSessionFacts()
        facts.canContinue = true
        XCTAssertNotEqual(base, sharedKey(session: facts))
    }

    // MARK: - Per-row identity

    private func rowKeys(
        _ messages: [StoreMessage],
        generating: Bool = false,
        shared: ChatHistoryRenderKey? = nil
    ) -> [String: ChatFrozenRowRenderKey] {
        let blocks = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let plan = ChatVisualTimelinePlan.build(
            cachedBlocks: blocks, loadedCount: 80, liveWork: nil, isGenerating: generating
        )
        let revisions = ChatBlockRevisionIndex.build(from: blocks)
        var keys: [String: ChatFrozenRowRenderKey] = [:]
        for item in plan.visualItems {
            keys[item.id] = ChatRenderState.frozenRowRenderKey(
                item: item,
                revisions: revisions,
                flags: ChatRenderState.frozenRowFlags(
                    item: item, isFirst: item.id == plan.firstVisualItemId, plan: plan
                ),
                shared: shared ?? sharedKey(generating: generating)
            )
        }
        return keys
    }

    private func conversation(lastAnswer: String = "second answer") -> [StoreMessage] {
        [
            message(id: "u1", order: 1, role: .user, text: "first question"),
            message(id: "a1", order: 2, role: .assistant, text: "first answer"),
            message(id: "u2", order: 3, role: .user, text: "second question"),
            message(id: "a2", order: 4, role: .assistant, text: lastAnswer)
        ]
    }

    func testRowKeysSurviveADeltaThatTouchesAnotherRow() {
        let before = rowKeys(conversation())
        let after = rowKeys(conversation(lastAnswer: "second answer, revised"))
        XCTAssertEqual(before.count, after.count)
        for id in before.keys where id != "turn_a2" {
            XCTAssertEqual(before[id], after[id], "\(id) did not change")
        }
        let touched = before.keys.filter { before[$0] != after[$0] }
        XCTAssertEqual(touched.count, 1, "only the row whose text grew repaints")
    }

    func testRowKeysSeeALateRewriteInTheMiddleOfALongText() {
        let body = String(repeating: "line of prose\n", count: 20_000)
        let before = rowKeys(conversation(lastAnswer: body + "a" + body))
        let after = rowKeys(conversation(lastAnswer: body + "b" + body))
        XCTAssertNotEqual(before.values.map(\.itemRevision), after.values.map(\.itemRevision))
    }

    func testRowRevisionTracksEveryPaintedFieldOfItsBlock() throws {
        func revision(_ edit: (inout StoreMessage) -> Void) -> Int {
            var answer = message(id: "a1", order: 2, role: .assistant, text: "answer")
            edit(&answer)
            let blocks = ChatTimelineBuilder(mode: .chat).build(messages: [
                message(id: "u1", order: 1, role: .user, text: "question"), answer
            ])
            return ChatBlockRevisionIndex.build(from: blocks).revision(for: groupConversationTurns(blocks)[1])
        }
        let base = revision { _ in }
        XCTAssertEqual(base, revision { _ in })
        let rail = LiveTurnPresentation(
            turnId: "t1",
            steps: [TurnStepSnapshot(
                id: "s1", kind: .tool, phase: .completed, title: "Read", summary: "a.swift",
                subtitle: nil, icon: .read, reasoning: nil, toolCallId: "c1", toolName: "read_file",
                argsPreview: nil, startedAt: 1
            )],
            startedAt: 1
        )
        var railWithPath = rail.steps[0]
        railWithPath.targetPath = "src/a.swift"
        let edits: [(String, (inout StoreMessage) -> Void)] = [
            ("text", { $0 = self.message(id: "a1", order: 2, role: .assistant, text: "answer!") }),
            ("plan approval marker", { $0.planApproval = true }),
            ("turnPresentation", { $0.turnPresentation = rail }),
            ("a rail step field the old token skipped", {
                $0.turnPresentation = LiveTurnPresentation(turnId: "t1", steps: [railWithPath], startedAt: 1)
            }),
            ("citations", { $0 = self.message(
                id: "a1", order: 2, role: .assistant, text: "answer",
                citations: [MessageCitation(url: "https://example.org/a", title: "A", publishedAt: nil)]
            ) }),
            ("inline widget", { $0 = self.message(
                id: "a1", order: 2, role: .assistant, text: "answer",
                inlineWidget: InlineWidget(
                    kind: "cards", title: "Pick", subtitle: nil, columns: nil, rows: nil,
                    metrics: nil, items: nil, replies: ["A"]
                )
            ) })
        ]
        var seen: Set<Int> = [base]
        for (name, edit) in edits {
            let changed = revision(edit)
            XCTAssertFalse(seen.contains(changed), "\(name) must move the row revision")
            seen.insert(changed)
        }
    }

    func testRevisionOfTheUserTurnAnAnswerRepliesToMovesTheAnswerRow() {
        func answerRevision(question: String) -> Int {
            let blocks = ChatTimelineBuilder(mode: .chat).build(messages: [
                message(id: "u1", order: 1, role: .user, text: question),
                message(id: "a1", order: 2, role: .assistant, text: "answer")
            ])
            return ChatBlockRevisionIndex.build(from: blocks).revision(for: groupConversationTurns(blocks)[1])
        }
        XCTAssertNotEqual(answerRevision(question: "one"), answerRevision(question: "two"))
    }

    func testLatestAnswerLosesItsLatestFlagWhenANewAnswerArrives() {
        let first = Array(conversation().prefix(2))
        let before = rowKeys(first)
        let after = rowKeys(conversation())
        XCTAssertNotEqual(before["turn_a1"]?.itemRevision, after["turn_a1"]?.itemRevision)
    }

    func testFooterFlagFollowsTheGenerationEdgeForTheNewestAnswerOnly() {
        let running = rowKeys(conversation(), generating: true)
        let finished = rowKeys(conversation(), generating: false)
        XCTAssertEqual(running["turn_a1"]?.flags, finished["turn_a1"]?.flags, "an older answer keeps its footer either way")
        XCTAssertEqual(running["turn_a1"]?.itemRevision, finished["turn_a1"]?.itemRevision)
        XCTAssertEqual(running["turn_a1"]?.flags.footerBlockIds, ["a_a1"])
        XCTAssertEqual(running["turn_a2"]?.flags.footerBlockIds, [])
        XCTAssertEqual(finished["turn_a2"]?.flags.footerBlockIds, ["a_a2"])
    }

    func testFirstRowFlagMarksOnlyTheTopOfTheTranscript() {
        let keys = rowKeys(conversation())
        XCTAssertEqual(keys.values.filter(\.flags.isFirst).map(\.itemId), ["u_u1"])
    }

    func testBlockTheBuildDidNotProduceIsHashedOnTheSpot() {
        let blocks = ChatTimelineBuilder(mode: .chat).build(messages: conversation())
        let injected = ChatTimelineItem.workActivity(WorkActivityPresentation(block: WorkActivityBlock(
            id: "work_t9",
            items: [.tools([message(id: "t9", order: 9, role: .tool, text: "ok", toolName: "read_file", toolCallId: "c9")])]
        )))
        let index = ChatBlockRevisionIndex.build(from: blocks)
        let item = ChatVisualTimelineItem.single(injected)
        XCTAssertEqual(index.revision(for: item), ChatBlockRevisionIndex.build(from: blocks + [injected]).revision(for: item))
        XCTAssertEqual(index.revision(for: item), index.revision(for: item))
    }

    func testHistoryHostDefersContentConstructionUntilBodyEvaluation() {
        var contentBuildCount = 0
        func buildContent() -> Text {
            contentBuildCount += 1
            return Text("history")
        }
        let host = ChatHistoryEquatableHost(key: "stable") {
            buildContent()
        }

        XCTAssertEqual(contentBuildCount, 0)
        _ = host.body
        XCTAssertEqual(contentBuildCount, 1)
    }

    func testHistoryEpochSkipsLiveOnlyPatches() {
        let service = MokunAPIService.shared
        service.currentState = AgentState(
            messages: (1...20).map { index in
                message(id: "u\(index)", order: index, role: .user, text: "message \(index)")
            },
            attachments: [],
            activeModel: "m",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: "s-hist-isolation",
            streamingText: nil,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32_000,
            activeTool: nil,
            activeToolCallId: nil,
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: "/tmp",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil,
            chatThinkingCapabilities: nil,
            activeSkills: nil,
            skillsVersion: 1
        )
        service.refreshHistoryIsolationFromCurrentState()
        let epoch = service.historyEpoch

        service.applyStatePatch([
            "generating": true,
            "streamingText": "token…"
        ])
        XCTAssertEqual(service.historyEpoch, epoch)
        XCTAssertEqual(service.currentState?.streamingText, "token…")

        service.applyStatePatch([
            "messagesDelta": ["upsert": [[
                "id": "u1",
                "order": 1,
                "role": "user",
                "text": "updated older message",
                "createdAt": 1.0
            ]]]
        ])
        XCTAssertGreaterThan(service.historyEpoch, epoch)
        XCTAssertEqual(service.currentState?.messages.first?.text, "updated older message")
    }

    func testSessionFactsAreEqualAcrossStreamingText() {
        let user = message(id: "u1", order: 1, role: .user, text: "question")
        let early = facts(agentState(messages: [user], generating: true, streamingText: "tok"))
        let later = facts(agentState(messages: [user], generating: true, streamingText: "token stream"))
        XCTAssertEqual(early, later)
    }

    /// The notice rule reads answer text only through the published edge.
    func testSessionFactsHideNothingWithoutTheStreamEdge() {
        let failedWithText = agentState(
            messages: [], generating: false, phase: "failed", canResume: true, streamingText: "partial"
        )
        XCTAssertEqual(
            ChatSessionFacts(state: failedWithText, streaming: StreamingEdges(failedWithText)).hiddenNoticeKinds,
            [.error]
        )
        XCTAssertTrue(
            ChatSessionFacts(state: failedWithText, streaming: StreamingEdges()).hiddenNoticeKinds.isEmpty
        )
    }

    func testLiveTurnEdgesIgnoreTheStreamingBodies() {
        func edges(_ text: String?) -> ChatLiveEdges {
            ChatLiveEdges(
                generating: true,
                live: LiveTurnProjection(agentState(messages: [], generating: true, streamingText: text)),
                lastAssistantHasTurnPresentation: false
            )
        }
        XCTAssertEqual(edges("tok"), edges("token stream"))
        XCTAssertEqual(edges(nil), edges("token stream"))
    }

    func testTranscriptFactsSeeWhetherTheNewestAssistantRowCarriesItsRail() {
        var withRail = message(id: "a1", order: 2, role: .assistant, text: "answer")
        withRail.turnPresentation = LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 1)
        let user = message(id: "u1", order: 1, role: .user, text: "question")
        XCTAssertTrue(TranscriptFacts(agentState(messages: [user, withRail], generating: false)).lastAssistantHasTurnPresentation)
        let bare = message(id: "a2", order: 3, role: .assistant, text: "later")
        XCTAssertFalse(TranscriptFacts(agentState(messages: [user, withRail, bare], generating: false)).lastAssistantHasTurnPresentation)
        XCTAssertFalse(TranscriptFacts(agentState(messages: [user], generating: false)).lastAssistantHasTurnPresentation)
    }

    func testStreamingEdgesMoveWhenAnAnswerStartsAndEndsNotPerToken() {
        let service = MokunAPIService.shared
        service.currentState = agentState(messages: [], generating: true)
        XCTAssertFalse(service.streamingEdges.hasAnswerText)

        let blank = EdgeFlag()
        withObservationTracking { _ = service.streamingEdges } onChange: { [blank] in blank.fire() }
        service.applyStatePatch(["streamingTextAppend": "  "])
        XCTAssertFalse(blank.fired, "whitespace is not an answer")

        let started = EdgeFlag()
        withObservationTracking { _ = service.streamingEdges } onChange: { [started] in started.fire() }
        service.applyStatePatch(["streamingTextAppend": "tok"])
        XCTAssertTrue(started.fired)
        XCTAssertTrue(service.streamingEdges.hasAnswerText)

        let growing = EdgeFlag()
        withObservationTracking { _ = service.streamingEdges } onChange: { [growing] in growing.fire() }
        service.applyStatePatch(["streamingTextAppend": "en and more"])
        XCTAssertFalse(growing.fired, "later tokens leave the edge alone")

        let ended = EdgeFlag()
        withObservationTracking { _ = service.streamingEdges } onChange: { [ended] in ended.fire() }
        service.applyStatePatch(["streamingText": NSNull()])
        XCTAssertTrue(ended.fired)
        XCTAssertFalse(service.streamingEdges.hasAnswerText)
    }

    /// The live host's accessor hears the stream; the transcript body's do not.
    func testTurnStateHearsTokensWhereTheTranscriptReadersDoNot() {
        let service = MokunAPIService.shared
        service.currentState = agentState(messages: [], generating: true)

        let turn = EdgeFlag()
        let current = EdgeFlag()
        let liveTurn = EdgeFlag()
        let facts = EdgeFlag()
        withObservationTracking { _ = service.turnState } onChange: { [turn] in turn.fire() }
        withObservationTracking { _ = service.currentState } onChange: { [current] in current.fire() }
        withObservationTracking { _ = service.liveTurn } onChange: { [liveTurn] in liveTurn.fire() }
        withObservationTracking { _ = service.transcriptFacts } onChange: { [facts] in facts.fire() }
        service.applyStatePatch(["streamingTextAppend": "tok", "tokensPerSecond": 40])
        XCTAssertTrue(turn.fired)
        XCTAssertFalse(current.fired)
        XCTAssertFalse(liveTurn.fired)
        XCTAssertFalse(facts.fired)

        let workspace = EdgeFlag()
        let turnAgain = EdgeFlag()
        withObservationTracking { _ = service.turnState } onChange: { [turnAgain] in turnAgain.fire() }
        withObservationTracking { _ = service.workspace } onChange: { [workspace] in workspace.fire() }
        service.applyStatePatch(["workspaceFilesRevision": 9])
        XCTAssertTrue(workspace.fired)
        XCTAssertFalse(turnAgain.fired, "the workspace is not part of the running turn")
    }

    func testSessionFactsCarryTheContinueTargetAndLastUser() {
        let first = message(id: "u1", order: 1, role: .user, text: "one")
        let reply = message(id: "a1", order: 2, role: .assistant, text: "answer")
        let last = message(id: "u2", order: 3, role: .user, text: "two")
        let stopped = facts(agentState(
            messages: [first, reply, last],
            generating: false,
            phase: "stopped",
            canResume: true
        ))
        XCTAssertEqual(stopped.lastUserOrder, 3)
        XCTAssertEqual(stopped.continueTargetMessageId, "u2")

        let running = facts(agentState(messages: [first, reply, last], generating: true))
        XCTAssertNil(running.continueTargetMessageId)
        XCTAssertTrue(running.generating)
        XCTAssertEqual(facts(nil), ChatSessionFacts())
    }

    func testSessionFactsHideOnlyNoticesTheLiveChromeStillShows() {
        let withStream = facts(agentState(
            messages: [],
            generating: false,
            phase: "failed",
            canResume: true,
            streamingText: "partial"
        ))
        XCTAssertEqual(withStream.hiddenNoticeKinds, [.error])

        let withoutStream = facts(agentState(
            messages: [],
            generating: false,
            phase: "failed",
            canResume: true
        ))
        XCTAssertTrue(withoutStream.hiddenNoticeKinds.isEmpty)
    }

    func testSessionFactsMarkAwaitingInputAndTheAnswerablePlan() {
        var plan = message(id: "a1", order: 2, role: .assistant, text: "plan")
        plan.planApproval = true
        let planned = facts(agentState(
            messages: [plan],
            generating: false,
            phase: "awaiting_input",
            approvalMode: .plan
        ))
        XCTAssertTrue(planned.awaitingUserInput)
        XCTAssertEqual(planned.answerablePlanMessageId, "a1")

        let outsidePlanMode = facts(agentState(
            messages: [plan],
            generating: false,
            approvalMode: .ask
        ))
        XCTAssertFalse(outsidePlanMode.awaitingUserInput)
        XCTAssertNil(outsidePlanMode.answerablePlanMessageId)
    }

    func testTimelineRailEqualityIgnoresCallbacks() {
        let step = TurnStepSnapshot(
            id: "s1", kind: .tool, phase: .completed, title: "Read", summary: "a.swift", subtitle: nil,
            icon: .read, reasoning: nil, toolCallId: "c1", toolName: "read_file", argsPreview: nil,
            startedAt: 1
        )
        let first = TurnSegmentedTimeline(steps: [step])
        let rebuilt = TurnSegmentedTimeline(steps: [step])
        XCTAssertEqual(first, rebuilt)
        XCTAssertNotEqual(first, TurnSegmentedTimeline(steps: [step], isLive: true))
        XCTAssertNotEqual(first, TurnSegmentedTimeline(steps: []))
    }

    private func facts(_ state: AgentState?) -> ChatSessionFacts {
        ChatSessionFacts(state: state, streaming: state.map(StreamingEdges.init) ?? StreamingEdges())
    }

    private func agentState(
        messages: [StoreMessage],
        generating: Bool,
        phase: String? = nil,
        canResume: Bool? = nil,
        streamingText: String? = nil,
        approvalMode: ApprovalMode = .ask
    ) -> AgentState {
        AgentState(
            messages: messages,
            attachments: [],
            activeModel: "m",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: generating,
            generationPhase: phase,
            generationNotice: nil,
            canResumeGeneration: canResume,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: "s-facts",
            streamingText: streamingText,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32_000,
            activeTool: nil,
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: "/tmp/facts",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil,
            approvalMode: approvalMode
        )
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        toolName: String? = nil,
        toolCallId: String? = nil,
        citations: [MessageCitation]? = nil,
        inlineWidget: InlineWidget? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: TimeInterval(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: toolCallId,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: citations,
            inlineWidget: inlineWidget
        )
    }
}
