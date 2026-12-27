import XCTest
@testable import Mokun

/// Scar 4 — generating == false before turnPresentation lands; live rail ownership.
@MainActor
final class ChatLiveOwnershipTests: XCTestCase {
    func testShowingLiveGenerationSurvivesHandoffGap() {
        // Scar 4: generating flipped false a tick before turnPresentation attaches.
        XCTAssertTrue(
            ChatChromePolicy.showingLiveGeneration(
                generating: false,
                hasUnpersistedLiveTurn: true
            )
        )
        XCTAssertTrue(
            ChatChromePolicy.showingLiveGeneration(
                generating: true,
                hasUnpersistedLiveTurn: false
            )
        )
        XCTAssertFalse(
            ChatChromePolicy.showingLiveGeneration(
                generating: false,
                hasUnpersistedLiveTurn: false
            )
        )
    }

    /// A mode switch repoints the link on purpose: only a settled runtime
    /// whose link stays down counts as a lost connection.
    func testRuntimeHandoverIsNotAConnectionLoss() {
        typealias Policy = ChatChromePolicy
        for handover in [RuntimeManager.RuntimeState.launching, .relaunching] {
            XCTAssertFalse(
                Policy.connectionLost(hasLiveState: true, isConnected: false, runtimeState: handover)
            )
        }
        for settled in [RuntimeManager.RuntimeState.running, .crashed, .stopped] {
            XCTAssertTrue(
                Policy.connectionLost(hasLiveState: true, isConnected: false, runtimeState: settled)
            )
        }
        XCTAssertFalse(Policy.connectionLost(hasLiveState: true, isConnected: true, runtimeState: .running))
        XCTAssertFalse(Policy.connectionLost(hasLiveState: false, isConnected: false, runtimeState: .running))
    }

    /// Scar 5: focusing an idle chat while another runs flips `generating`
    /// true → false, but no run ended — no settle, no "response ready".
    func testFocusChangeIsNotAGenerationTransition() {
        typealias Key = ChatChromePolicy.LiveGenerationKey
        XCTAssertNil(
            ChatChromePolicy.generationTransition(
                from: Key(sessionId: "running", generating: true),
                to: Key(sessionId: "idle", generating: false)
            )
        )
        let ended = ChatChromePolicy.generationTransition(
            from: Key(sessionId: "s1", generating: true),
            to: Key(sessionId: "s1", generating: false)
        )
        XCTAssertEqual(ended?.was, true)
        XCTAssertEqual(ended?.now, false)
    }

    private func railWithTool(callId: String = "c1") -> LiveTurnPresentation {
        LiveTurnPresentation(
            turnId: "t1",
            steps: [
                TurnStepSnapshot(
                    id: "s1",
                    kind: .tool,
                    phase: .completed,
                    title: "Read",
                    summary: "",
                    subtitle: nil,
                    icon: .read,
                    reasoning: nil,
                    toolCallId: callId,
                    toolName: "workspace_read",
                    argsPreview: nil,
                    startedAt: 1
                )
            ],
            startedAt: 1
        )
    }

    private func projection(
        presentation: LiveTurnPresentation? = nil,
        activeTool: String? = nil
    ) -> LiveTurnProjection {
        LiveTurnProjection(
            presentation: presentation, toolCallRecords: [], activeTool: activeTool,
            activeToolCallId: nil, activeSubAgents: [], inlineNotice: nil
        )
    }

    func testHasUnpersistedLiveTurnWhenAssistantLacksTurnPresentation() {
        let live = railWithTool()
        XCTAssertTrue(
            ChatChromePolicy.hasUnpersistedLiveTurnPresentation(
                live: live,
                lastAssistantHasTurnPresentation: false
            )
        )
        XCTAssertFalse(
            ChatChromePolicy.hasUnpersistedLiveTurnPresentation(
                live: live,
                lastAssistantHasTurnPresentation: true
            )
        )
        XCTAssertFalse(
            ChatChromePolicy.hasUnpersistedLiveTurnPresentation(
                live: LiveTurnPresentation(turnId: "t1", steps: [], startedAt: 1),
                lastAssistantHasTurnPresentation: false
            )
        )
    }

    /// The transcript body keys its visual plan on these edges, not on the stream.
    func testLiveEdgesCarryThePlanInputsOfTheRunningTurn() {
        let running = ChatLiveEdges(
            generating: true,
            live: projection(presentation: railWithTool(callId: "c1"), activeTool: "workspace_read"),
            lastAssistantHasTurnPresentation: false
        )
        XCTAssertEqual(running.activeToolName, "workspace_read")
        XCTAssertEqual(running.coveredToolCallIds, ["c1"])
        XCTAssertTrue(running.showingLiveGeneration)

        let idle = ChatLiveEdges(generating: false, live: .idle, lastAssistantHasTurnPresentation: false)
        XCTAssertNil(idle.activeToolName)
        XCTAssertTrue(idle.coveredToolCallIds.isEmpty)
        XCTAssertFalse(idle.showingLiveGeneration)
    }

    func testLiveEdgesKeepTheChromeThroughTheHandoffGapOnly() {
        let rail = projection(presentation: railWithTool())
        XCTAssertTrue(
            ChatLiveEdges(generating: false, live: rail, lastAssistantHasTurnPresentation: false).showingLiveGeneration,
            "generating flipped false before the rail was persisted"
        )
        XCTAssertFalse(
            ChatLiveEdges(generating: false, live: rail, lastAssistantHasTurnPresentation: true).showingLiveGeneration,
            "the rail landed on the assistant row"
        )
    }

    func testLiveEdgesMoveWithTheActiveTool() {
        let rail = projection(presentation: railWithTool())
        XCTAssertNotEqual(
            ChatLiveEdges(generating: true, live: rail, lastAssistantHasTurnPresentation: false),
            ChatLiveEdges(
                generating: true,
                live: projection(presentation: railWithTool(), activeTool: "shell_exec"),
                lastAssistantHasTurnPresentation: false
            )
        )
    }

    func testStreamingRowYieldsPulseToTurnChromeWithoutAnswerTokens() {
        XCTAssertFalse(
            ChatChromePolicy.shouldShowLiveGenerationRow(
                status: .whimsicalIdle,
                generating: true,
                promptProgress: nil,
                hasStreamingText: false,
                turnChromeOwnsPulse: true
            ),
            "StreamingRow must not steal wipe-ellipsis while tools/thinking own the rail"
        )
        XCTAssertTrue(
            ChatChromePolicy.shouldShowLiveGenerationRow(
                status: .whimsicalIdle,
                generating: true,
                promptProgress: nil,
                hasStreamingText: true,
                turnChromeOwnsPulse: true
            )
        )
    }

    func testFailedStatusKeepsRowOnlyWhileStreamingTextRemains() {
        XCTAssertTrue(
            ChatChromePolicy.shouldShowLiveGenerationRow(
                status: .failed(SystemNoticePresentation(title: "boom", detail: nil, icon: "exclamationmark.circle")),
                generating: false,
                promptProgress: nil,
                hasStreamingText: true,
                turnChromeOwnsPulse: false
            )
        )
        XCTAssertFalse(
            ChatChromePolicy.shouldShowLiveGenerationRow(
                status: .failed(SystemNoticePresentation(title: "boom", detail: nil, icon: "exclamationmark.circle")),
                generating: false,
                promptProgress: nil,
                hasStreamingText: false,
                turnChromeOwnsPulse: false
            )
        )
    }

    func testCrossSessionBleedGuardEmptiesBlocksMidSwitch() {
        // Scar 3: previous chat's blocks must not paint under the new session id.
        XCTAssertFalse(
            ChatChromePolicy.blocksBelongToDisplayedSession(
                cachedBlocksSessionId: "old",
                displayedSessionId: "new"
            )
        )
        XCTAssertTrue(
            ChatChromePolicy.blocksBelongToDisplayedSession(
                cachedBlocksSessionId: "s1",
                displayedSessionId: "s1"
            )
        )
    }

    // MARK: Scar 5 — volatile live rail must not blank uncovered transcript tools

    func testEmptyLiveRailDoesNotCoverTranscriptWork() {
        let block = WorkActivityBlock(
            id: "work_t1",
            items: [.tools([
                message(id: "t1", order: 1, role: .tool, text: "✓", toolName: "shell_exec", toolCallId: "c1")
            ])]
        )
        XCTAssertFalse(
            ChatChromePolicy.workActivityFullyCovered(block, coveredToolCallIds: []),
            "Empty live rail must leave transcript tools visible"
        )
        XCTAssertTrue(
            ChatChromePolicy.coveredToolCallIds(from: []).isEmpty
        )
    }

    func testPartialLiveRailLeavesUncoveredToolsVisible() {
        let covered = ChatChromePolicy.coveredToolCallIds(from: [
            TurnStepSnapshot(
                id: "s2",
                kind: .tool,
                phase: .completed,
                title: "Ran",
                summary: "",
                subtitle: nil,
                icon: .terminal,
                reasoning: nil,
                toolCallId: "c2",
                toolName: "shell_exec",
                argsPreview: nil,
                startedAt: 2
            )
        ])
        let early = WorkActivityBlock(
            id: "work_t1",
            items: [.tools([
                message(id: "t1", order: 1, role: .tool, text: "✓", toolName: "shell_exec", toolCallId: "c1")
            ])]
        )
        let late = WorkActivityBlock(
            id: "work_t2",
            items: [.tools([
                message(id: "t2", order: 2, role: .tool, text: "✓", toolName: "shell_exec", toolCallId: "c2")
            ])]
        )
        XCTAssertFalse(ChatChromePolicy.workActivityFullyCovered(early, coveredToolCallIds: covered))
        XCTAssertTrue(ChatChromePolicy.workActivityFullyCovered(late, coveredToolCallIds: covered))
    }

    func testMergeRailStepsPrependsUncoveredTranscriptTools() {
        let liveOnlyTail = [
            TurnStepSnapshot(
                id: "s2",
                kind: .tool,
                phase: .running,
                title: "Ran",
                summary: "npm install",
                subtitle: nil,
                icon: .terminal,
                reasoning: nil,
                toolCallId: "c2",
                toolName: "shell_exec",
                argsPreview: nil,
                startedAt: 2
            )
        ]
        let fallback = [
            TurnStepSnapshot(
                id: "recon_c1",
                kind: .tool,
                phase: .completed,
                title: "Ran",
                summary: "ls",
                subtitle: nil,
                icon: .terminal,
                reasoning: nil,
                toolCallId: "c1",
                toolName: "shell_exec",
                argsPreview: nil,
                startedAt: 1
            ),
            TurnStepSnapshot(
                id: "recon_c2",
                kind: .tool,
                phase: .completed,
                title: "Ran",
                summary: "npm install",
                subtitle: nil,
                icon: .terminal,
                reasoning: nil,
                toolCallId: "c2",
                toolName: "shell_exec",
                argsPreview: nil,
                startedAt: 2
            )
        ]
        let merged = ChatChromePolicy.mergeRailSteps(primary: liveOnlyTail, fallback: fallback)
        XCTAssertEqual(merged.map(\.toolCallId), ["c1", "c2"])
    }

    func testFilteredTimelineKeepsUncoveredWorkWhenLiveRailPartial() {
        let early = ChatTimelineItem.workActivity(WorkActivityPresentation(block: WorkActivityBlock(
            id: "work_t1",
            items: [.tools([
                message(id: "t1", order: 1, role: .tool, text: "✓", toolName: "shell_exec", toolCallId: "c1")
            ])]
        )))
        let late = ChatTimelineItem.workActivity(WorkActivityPresentation(block: WorkActivityBlock(
            id: "work_t2",
            items: [.tools([
                message(id: "t2", order: 2, role: .tool, text: "✓", toolName: "shell_exec", toolCallId: "c2")
            ])]
        )))
        let kept = filteredTimelineBlocks(
            [early, late],
            removingWorkCoveredBy: ["c2"]
        )
        XCTAssertEqual(kept.count, 1)
        XCTAssertEqual(kept.first?.messageIds, ["t1"])
    }

    // MARK: Scar 6 — long thinking handoff must not dual-inject / trap on reconstruct

    func testLiveThinkingNotInjectedWhenAssistantAlreadyOnTimeline() {
        let assistant = message(
            id: "a1",
            order: 1,
            role: .assistant,
            text: "",
            reasoning: String(repeating: "thinking ", count: 400)
        )
        let timeline: [ChatTimelineItem] = [
            .assistant(AssistantMessagePresentation(
                message: assistant,
                precedingUserMessage: nil,
                citations: [],
                markdownText: "",
                copyText: "",
                footerTimestamp: ""
            ))
        ]
        let live = WorkActivityBlock(
            id: "work_live_a1",
            items: [.thinking(assistant)]
        )
        XCTAssertNil(
            ChatChromePolicy.liveWorkForTimelineInjection(live, timelineBlocks: timeline),
            "Reasoning-only assistant already on timeline must not get a second live thinking row"
        )
        let visible = visibleTimelineBlocks(windowedBlocks: timeline, liveWork: live)
        XCTAssertEqual(visible.count, 1)
        XCTAssertEqual(visible.first?.messageIds, ["a1"])
    }

    func testLiveToolsStillInjectedWhenAssistantThinkingAlreadyOnTimeline() {
        let assistant = message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "plan")
        let tool = message(
            id: "t1",
            order: 2,
            role: .tool,
            text: "✓",
            toolName: "workspace_read",
            toolCallId: "c1"
        )
        let timeline: [ChatTimelineItem] = [
            .assistant(AssistantMessagePresentation(
                message: assistant,
                precedingUserMessage: nil,
                citations: [],
                markdownText: "",
                copyText: "",
                footerTimestamp: ""
            ))
        ]
        let live = WorkActivityBlock(
            id: "work_live_a1",
            items: [.thinking(assistant), .tools([tool])]
        )
        let injectable = ChatChromePolicy.liveWorkForTimelineInjection(live, timelineBlocks: timeline)
        XCTAssertEqual(injectable?.messageIds, ["t1"])
        XCTAssertFalse(
            injectable?.items.contains(where: {
                if case .thinking = $0 { return true }
                return false
            }) == true
        )
    }

    func testPrimaryRailSkipsTranscriptFallbackForThinkingOnly() {
        let thinkingPrimary = [
            TurnStepSnapshot(
                id: "step_think_1",
                kind: .thinking,
                phase: .running,
                title: "Thinking",
                summary: "…",
                subtitle: nil,
                icon: .tool,
                reasoning: "long thought",
                toolCallId: nil,
                toolName: nil,
                argsPreview: nil,
                startedAt: 1
            )
        ]
        XCTAssertFalse(
            ChatChromePolicy.primaryRailNeedsTranscriptFallback(
                primary: thinkingPrimary,
                turnHasToolMaterial: false
            )
        )
        XCTAssertTrue(
            ChatChromePolicy.primaryRailNeedsTranscriptFallback(
                primary: thinkingPrimary,
                turnHasToolMaterial: true
            )
        )
    }

    func testReconstructSurvivesDualAssistantAndLiveThinkingSameId() {
        // Crash repro: same message as workActivity.thinking + .assistant →
        // duplicate recon_think_<id> used to trap uniqueKeysWithValues.
        let assistant = message(
            id: "a1",
            order: 1,
            role: .assistant,
            text: "",
            reasoning: "I considered route A vs B at length."
        )
        let turn = ConversationTurnPresentation(items: [
            .workActivity(WorkActivityPresentation(block: WorkActivityBlock(
                id: "work_live_a1",
                items: [.thinking(assistant)]
            ))),
            .assistant(AssistantMessagePresentation(
                message: assistant,
                precedingUserMessage: nil,
                citations: [],
                markdownText: "",
                copyText: "",
                footerTimestamp: ""
            ))
        ])
        let steps = reconstructTurnSteps(from: turn)
        XCTAssertEqual(steps.count, 1)
        XCTAssertEqual(steps[0].kind, .thinking)
        XCTAssertEqual(steps[0].id, "recon_think_a1")
        XCTAssertEqual(Set(steps.map(\.id)).count, steps.count)
    }

    func testTurnStepsByIdKeepsLatestOnDuplicateKeys() {
        let first = TurnStepSnapshot(
            id: "dup",
            kind: .thinking,
            phase: .running,
            title: "Thinking",
            summary: "old",
            subtitle: nil,
            icon: .tool,
            reasoning: "old",
            toolCallId: nil,
            toolName: nil,
            argsPreview: nil,
            startedAt: 1
        )
        let second = TurnStepSnapshot(
            id: "dup",
            kind: .thinking,
            phase: .completed,
            title: "Thinking",
            summary: "new",
            subtitle: nil,
            icon: .tool,
            reasoning: "new",
            toolCallId: nil,
            toolName: nil,
            argsPreview: nil,
            startedAt: 1,
            completedAt: 2
        )
        let byId = turnStepsById([first, second])
        XCTAssertEqual(byId["dup"]?.summary, "new")
        XCTAssertEqual(byId["dup"]?.phase, .completed)
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        toolName: String? = nil,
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
