import XCTest
import Observation
@testable import Mokun

private struct FlightTestError: Error {}

/// `onChange` fires synchronously on the mutating thread; the box only
/// satisfies the Sendable closure requirement.
private final class ObservationFlag: @unchecked Sendable {
    private(set) var fired = false
    func fire() { fired = true }
}

/// Counts how many times a fetch closure actually ran.
private actor FetchCounter {
    private(set) var runs = 0
    func run(sleepMs: UInt64) async -> Int {
        runs += 1
        let mine = runs
        if sleepMs > 0 { try? await Task.sleep(nanoseconds: sleepMs * 1_000_000) }
        return mine
    }
}

@MainActor
final class SingleFlightCacheTests: XCTestCase {
    func testCoalescesConcurrentCallersIntoOneFetch() async throws {
        let cache = SingleFlightCache<Int>()
        let counter = FetchCounter()
        // Both callers arrive while the first fetch is still sleeping — they must
        // share it, not fire a second network request.
        async let a = cache.run { await counter.run(sleepMs: 40) }
        async let b = cache.run { await counter.run(sleepMs: 40) }
        _ = try await (a, b)
        let runs = await counter.runs
        XCTAssertEqual(runs, 1)
    }

    func testPropagatesRealError() async {
        let cache = SingleFlightCache<Int>()
        do {
            _ = try await cache.run { throw FlightTestError() }
            XCTFail("expected the fetch error to propagate, not be swallowed")
        } catch is FlightTestError {
            // expected — the old Task<_, Never> pattern lost this.
        } catch {
            XCTFail("wrong error type: \(error)")
        }
    }

    func testSequentialCallsAfterCompletionRefetch() async throws {
        let cache = SingleFlightCache<Int>()
        let counter = FetchCounter()
        _ = try await cache.run { await counter.run(sleepMs: 0) }
        _ = try await cache.run { await counter.run(sleepMs: 0) }
        let runs = await counter.runs
        XCTAssertEqual(runs, 2)
    }
}

@MainActor
final class MokunAPIServicePatchTests: XCTestCase {
    func testStatePatchPreservesSkillsVersion() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 7)

        service.applyStatePatch([
            "generating": true,
            "streamingText": "hello"
        ])

        XCTAssertEqual(service.currentState?.skillsVersion, 7)
        XCTAssertEqual(service.currentState?.streamingText, "hello")
        XCTAssertEqual(service.currentState?.generating, true)
    }

    func testStatePatchPreservesRuntimeInstanceId() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 1, runtimeInstanceId: "proc-1")

        service.applyStatePatch(["streamingText": "x"])

        // A lightweight patch must not reset the process id — otherwise a
        // reconnect after a patch can no longer detect a runtime restart.
        XCTAssertEqual(service.currentState?.runtimeInstanceId, "proc-1")
    }

    func testStreamingOnlyPatchNotifiesLiveReadersButNotCurrentStateReaders() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 1)

        var cold = ObservationFlag()
        var live = ObservationFlag()
        withObservationTracking { _ = service.currentState } onChange: { [cold] in cold.fire() }
        withObservationTracking { _ = service.liveState } onChange: { [live] in live.fire() }
        service.applyStatePatch(["streamingTextAppend": "tok", "tokensPerSecond": 42])
        XCTAssertFalse(cold.fired, "Per-token patches must not re-render currentState readers")
        XCTAssertTrue(live.fired)
        XCTAssertEqual(service.currentState?.streamingText, "tok")

        cold = ObservationFlag()
        live = ObservationFlag()
        withObservationTracking { _ = service.currentState } onChange: { [cold] in cold.fire() }
        withObservationTracking { _ = service.liveState } onChange: { [live] in live.fire() }
        service.applyStatePatch(["streamingTextAppend": "!", "generating": true])
        XCTAssertTrue(cold.fired, "Any non-streaming key notifies every reader")
        XCTAssertTrue(live.fired)
    }

    func testTodosPatchReplacesTheListAndNullEmptiesIt() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 3)

        service.applyStatePatch(["todos": [
            ["id": "t1", "content": "write tests", "status": "in_progress", "obligationEpochId": "e1"],
            ["id": "t2", "content": "ship", "status": "pending", "kind": "work"]
        ]])
        XCTAssertEqual(service.currentState?.todos.map(\.id), ["t1", "t2"])
        XCTAssertEqual(service.currentState?.todos.first?.isInProgress, true)
        XCTAssertEqual(service.currentState?.todos.last?.kind, "work")
        XCTAssertEqual(service.currentState?.skillsVersion, 3, "untouched fields carry over")

        service.applyStatePatch(["generating": true])
        XCTAssertEqual(service.currentState?.todos.count, 2, "a patch without the key leaves the list")

        service.applyStatePatch(["todos": NSNull()])
        XCTAssertEqual(service.currentState?.todos.count, 0)
    }

    func testPendingPermissionPatchSetsAndClears() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 1)
        XCTAssertNil(service.currentState?.pendingPermission)

        let ask: [String: Any] = [
            "toolCallId": "call_1", "toolName": "shell_exec", "reason": "npm test",
            "requestedBy": ["id": "sa_1", "name": "reviewer"]
        ]
        service.applyStatePatch(["pendingPermission": ask])
        XCTAssertEqual(service.currentState?.pendingPermission?.toolCallId, "call_1")
        XCTAssertEqual(service.currentState?.pendingPermission?.requestedBy?.name, "reviewer")

        let predecoded = AgentStatePatchPlane.predecoded(["pendingPermission": ask])
        XCTAssertTrue(predecoded["pendingPermission"] is PendingPermission)
        service.applyStatePatch(["pendingPermission": NSNull()])
        XCTAssertNil(service.currentState?.pendingPermission, "null clears the dialog")

        service.applyStatePatch(predecoded)
        XCTAssertEqual(service.currentState?.pendingPermission?.toolName, "shell_exec")

        service.applyStatePatch(["generating": true])
        XCTAssertNotNil(service.currentState?.pendingPermission, "a patch without the key keeps the dialog")
    }

    func testTodosAndPermissionPatchesNotifyCurrentStateReaders() {
        let service = MokunAPIService.shared
        service.currentState = state(skillsVersion: 1)

        let cold = ObservationFlag()
        withObservationTracking { _ = service.currentState } onChange: { [cold] in cold.fire() }
        service.applyStatePatch(["todos": [["id": "t1", "content": "a", "status": "pending"]]])
        XCTAssertTrue(cold.fired, "todos are not streaming-only: views reading currentState must refresh")

        let permission = ObservationFlag()
        withObservationTracking { _ = service.currentState } onChange: { [permission] in permission.fire() }
        service.applyStatePatch(["pendingPermission": ["toolCallId": "c", "toolName": "t", "reason": "r"]])
        XCTAssertTrue(permission.fired)
    }

    // MARK: - AgentStateMerge

    func testMergeAdoptsSameProcessThinnerSnapshot() {
        // Same runtime deliberately trimmed history — trust it.
        let previous = mergeState(instanceId: "proc-1", messageCount: 8)
        let incoming = mergeState(instanceId: "proc-1", messageCount: 1)
        XCTAssertFalse(AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: incoming))
    }

    func testMergeKeepsLocalOnRestartWithThinnerSnapshot() {
        // Fresh process, same session, thinner history — keep the local transcript.
        let previous = mergeState(instanceId: "proc-1", messageCount: 8)
        let incoming = mergeState(instanceId: "proc-2", messageCount: 1)
        XCTAssertTrue(AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: incoming))
    }

    func testMergeAdoptsRestartOnceHistoryCatchesUp() {
        let previous = mergeState(instanceId: "proc-1", messageCount: 8)
        let incoming = mergeState(instanceId: "proc-2", messageCount: 8)
        XCTAssertFalse(AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: incoming))
    }

    func testMergeAdoptsWhenSessionChanged() {
        let previous = mergeState(instanceId: "proc-1", sessionId: "a", messageCount: 8)
        let incoming = mergeState(instanceId: "proc-2", sessionId: "b", messageCount: 0)
        XCTAssertFalse(AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: incoming))
    }

    func testMergeAdoptsWhenInstanceIdUnknown() {
        // Older runtime without an id — never treated as a restart.
        let previous = mergeState(instanceId: nil, messageCount: 8)
        let incoming = mergeState(instanceId: nil, messageCount: 0)
        XCTAssertFalse(AgentStateMerge.shouldKeepLocalTranscript(previous: previous, incoming: incoming))
    }

    func testMessagesPreservingExpandedOlderKeepsPrefetchedPages() {
        let previous = (0..<10).map { msg($0) }
        let incoming = (5..<10).map { msg($0) } // wire viewport
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: previous,
            incoming: incoming
        )
        XCTAssertEqual(merged.map(\.order), Array(0..<10))
    }

    func testMessagesPreservingExpandedOlderDropsOptimisticUserPlaceholder() {
        let committed = (0..<4).map { msg($0) }
        let optimistic = userMessage(id: "msg_client_1", order: 4, text: "Please continue")
        let server = userMessage(id: "msg_server_1", order: 4, text: "Please continue")
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: committed + [optimistic],
            incoming: committed + [server]
        )
        XCTAssertEqual(merged.map(\.id), (0..<4).map { "m\($0)" } + ["msg_server_1"])
    }

    func testMessagesPreservingExpandedOlderKeepsRepeatedUserTextAtDifferentOrders() {
        let first = userMessage(id: "u1", order: 1, text: "again")
        let second = userMessage(id: "u2", order: 3, text: "again")
        let optimistic = userMessage(id: "opt", order: 4, text: "again")
        let server = userMessage(id: "srv", order: 4, text: "again")
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: [first, msg(2), second, optimistic],
            incoming: [first, msg(2), second, server]
        )
        XCTAssertEqual(merged.map(\.id), ["u1", "m2", "u2", "srv"])
    }

    func testMessagesPreservingExpandedOlderReturnsOnlyTheWindowWhenLocalDoesNotReachIt() {
        let previous = (0..<10).map { msg($0) } // stale: the run went on without us
        let incoming = (300..<420).map { msg($0) }
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: previous,
            incoming: incoming
        )
        XCTAssertEqual(merged.map(\.order), Array(300..<420))
    }

    func testMessagesPreservingExpandedOlderKeepsLocalThatReachesTheWindowWithGaps() {
        // Orders are monotonic, not consecutive.
        let previous = [0, 2, 4, 6].map { msg($0) }
        let incoming = [5, 7, 9].map { msg($0) }
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: previous,
            incoming: incoming
        )
        XCTAssertEqual(merged.map(\.order), [0, 2, 4, 5, 6, 7, 9])
    }

    func testMessagesPreservingExpandedOlderStrictPrependIsUnchanged() {
        let previous = (10..<20).map { msg($0) }
        let page = (0..<10).map { msg($0) }
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: previous,
            incoming: page
        )
        XCTAssertEqual(merged.map(\.order), Array(0..<20))
    }

    func testMessagesPreservingExpandedOlderKeepsLocalWhenTheWindowHasNoRows() {
        let previous = (0..<4).map { msg($0) }
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(previous: previous, incoming: [])
        XCTAssertEqual(merged.map(\.order), [0, 1, 2, 3])
    }

    func testOptimisticUserRowIsReplacedByACommittedRowAtALaterOrder() {
        let committed = (0..<4).map { assistantMessage($0) }
        let optimistic = userMessage(id: "msg_client_1", order: 4, text: "Please continue")
        let server = userMessage(id: "msg_server_1", order: 6, text: "Please continue")
        let reconciled = AgentStateMerge.reconcilingOptimisticUserPlaceholders(
            merged: committed + [optimistic, server],
            before: committed + [optimistic],
            authoritative: [server]
        )
        XCTAssertEqual(reconciled.map(\.id), ["m0", "m1", "m2", "m3", "msg_server_1"])
    }

    func testCommittedUserRowBehindAnAnswerIsNeverTakenForAPlaceholder() {
        let earlier = userMessage(id: "u1", order: 1, text: "again")
        let answer = assistantMessage(2)
        let fromAnotherClient = userMessage(id: "u5", order: 5, text: "again")
        let reconciled = AgentStateMerge.reconcilingOptimisticUserPlaceholders(
            merged: [earlier, answer, fromAnotherClient],
            before: [earlier, answer],
            authoritative: [fromAnotherClient]
        )
        XCTAssertEqual(reconciled.map(\.id), ["u1", "m2", "u5"])
    }

    func testOneCommittedRowReplacesOnlyOnePlaceholderOfTheSameText() {
        let first = userMessage(id: "p1", order: 1, text: "ok")
        let second = userMessage(id: "p2", order: 2, text: "ok")
        let server = userMessage(id: "srv", order: 3, text: "ok")
        let reconciled = AgentStateMerge.reconcilingOptimisticUserPlaceholders(
            merged: [first, second, server],
            before: [first, second],
            authoritative: [server]
        )
        XCTAssertEqual(reconciled.map(\.id), ["p1", "srv"])
    }

    // MARK: - Full frames are authoritative for their window

    private func assistantMessage(_ i: Int) -> StoreMessage {
        let json = "{\"id\":\"m\(i)\",\"order\":\(i),\"role\":\"assistant\",\"text\":\"m\(i)\",\"createdAt\":0}"
        return try! JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    func testFullFrameDropsRowsTheRuntimeDeletedInsideItsWindow() {
        let local = (0..<10).map { assistantMessage($0) }
        let incoming = [5, 7, 9].map { assistantMessage($0) } // 6 and 8 were removed
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: local, incoming: incoming, olderAvailable: true)
        XCTAssertEqual(merged.map(\.order), [0, 1, 2, 3, 4, 5, 7, 9])
    }

    func testFullFrameDropsLocalRowsNewerThanTheWindowsEnd() {
        let local = (0..<10).map { assistantMessage($0) } // a rewind removed 7...9
        let incoming = (4..<7).map { assistantMessage($0) }
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: local, incoming: incoming, olderAvailable: true)
        XCTAssertEqual(merged.map(\.order), Array(0..<7))
    }

    func testEmptyFrameOfAnExhaustedTranscriptClearsTheChat() {
        let local = (0..<4).map { assistantMessage($0) }
        XCTAssertTrue(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: [], olderAvailable: false).isEmpty)
        XCTAssertEqual(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: [], olderAvailable: true).count, 4)
    }

    func testFullFrameKeepsAnOptimisticUserRowTheRuntimeHasNotCommittedYet() {
        let committed = (0..<4).map { assistantMessage($0) }
        let optimistic = userMessage(id: "msg_client_1", order: 4, text: "Please continue")
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: committed + [optimistic], incoming: committed, olderAvailable: false)
        XCTAssertEqual(merged.map(\.id), ["m0", "m1", "m2", "m3", "msg_client_1"])
    }

    func testFullFrameReplacesTheOptimisticRowOnceTheCommittedRowArrives() {
        let committed = (0..<4).map { assistantMessage($0) }
        let optimistic = userMessage(id: "msg_client_1", order: 4, text: "Please continue")
        // Orders are monotonic, not consecutive: the committed row skipped ahead.
        let server = userMessage(id: "msg_server_1", order: 6, text: "Please continue")
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: committed + [optimistic], incoming: committed + [server], olderAvailable: false)
        XCTAssertEqual(merged.map(\.id), ["m0", "m1", "m2", "m3", "msg_server_1"])
    }

    func testFullFrameReplacesAnOptimisticRowByTextWhenTheCommittedRowSitsBelowIt() {
        let optimistic = userMessage(id: "msg_client_1", order: 4, text: "Please continue")
        let server = userMessage(id: "msg_server_1", order: 3, text: "Please continue")
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: (0..<4).map { assistantMessage($0) } + [optimistic],
            incoming: (0..<3).map { assistantMessage($0) } + [server],
            olderAvailable: false)
        XCTAssertEqual(merged.map(\.id), ["m0", "m1", "m2", "msg_server_1"])
    }

    func testFullFrameDoesNotKeepAStaleUserRowBehindAnAssistantTail() {
        let local = [assistantMessage(1), userMessage(id: "u2", order: 2, text: "q"), assistantMessage(3)]
        let incoming = [assistantMessage(1)] // rewound to before the question
        let merged = AgentStateMerge.messagesApplyingFrame(
            local: local, incoming: incoming, olderAvailable: false)
        XCTAssertEqual(merged.map(\.id), ["m1"])
    }

    func testTranscriptOlderAvailableFollowsTheIncomingFlagWhenLocalWasDropped() {
        var previous = mergeState(instanceId: "proc-1", messageCount: 10)
        previous.transcriptOlderAvailable = false
        var incoming = mergeState(instanceId: "proc-1", messageCount: 0)
        incoming.messages = (300..<420).map { msg($0) }
        incoming.transcriptOlderAvailable = true
        let merged = AgentStateMerge.messagesPreservingExpandedOlder(
            previous: previous.messages,
            incoming: incoming.messages
        )
        XCTAssertTrue(
            AgentStateMerge.transcriptOlderAvailable(
                previous: previous,
                incoming: incoming,
                mergedMessageCount: merged.count
            ),
            "the dropped rows are refetchable, so the loader must stay armed"
        )
    }

    func testTranscriptOlderAvailableStaysExhaustedAcrossViewportSnapshots() {
        var previous = mergeState(instanceId: "proc-1", messageCount: 10)
        previous.transcriptOlderAvailable = false
        let incoming = mergeState(instanceId: "proc-1", messageCount: 5)
        // Incoming viewport still claims olderAvailable=true.
        var thin = incoming
        thin.transcriptOlderAvailable = true
        let flag = AgentStateMerge.transcriptOlderAvailable(
            previous: previous,
            incoming: thin,
            mergedMessageCount: 10
        )
        XCTAssertFalse(flag)
    }

    func testTranscriptOlderAvailablePatchAcceptsInitialTrueUntilViewportIsExceeded() {
        XCTAssertTrue(
            AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: false,
                incomingFlag: true,
                localMessageCount: 80
            )
        )
        XCTAssertTrue(
            AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: false,
                incomingFlag: true,
                localMessageCount: AgentStateMerge.wireMessageViewport
            )
        )
        XCTAssertFalse(
            AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: false,
                incomingFlag: true,
                localMessageCount: AgentStateMerge.wireMessageViewport + 1
            )
        )
        XCTAssertFalse(
            AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: false,
                incomingFlag: false,
                localMessageCount: 80
            )
        )
        XCTAssertTrue(
            AgentStateMerge.transcriptOlderAvailableApplyingPatch(
                previousFlag: true,
                incomingFlag: true,
                localMessageCount: AgentStateMerge.wireMessageViewport + 50
            )
        )
    }

    func testIpcJSONDecodesStoreMessagesFromAnyCodableArray() throws {
        let json = """
        {"id":"1","result":{"messages":[{"id":"m1","order":3,"role":"user","text":"hi","createdAt":1},{"id":"m2","order":4,"role":"assistant","text":"hello","createdAt":2}],"olderAvailable":true}}
        """
        let ipc = try JSONDecoder().decode(IpcResponse.self, from: Data(json.utf8))
        guard let result = ipc.result?.value as? [String: Any],
              let raw = result["messages"] else {
            return XCTFail("expected dict IPC result with messages")
        }
        let messages: [StoreMessage] = try IpcJSON.decode(raw)
        XCTAssertEqual(messages.map(\.id), ["m1", "m2"])
        XCTAssertEqual(messages.map(\.order), [3, 4])
        XCTAssertEqual(result["olderAvailable"] as? Bool, true)
    }

    private func msg(_ i: Int) -> StoreMessage {
        let json = "{\"id\":\"m\(i)\",\"order\":\(i),\"role\":\"user\",\"text\":\"m\(i)\",\"createdAt\":0}"
        return try! JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    private func userMessage(id: String, order: Int, text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: .user,
            text: text,
            reasoning: nil,
            createdAt: TimeInterval(order),
            agentId: nil,
            toolName: nil,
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

    private func mergeState(
        instanceId: String?,
        sessionId: String = "session-1",
        messageCount: Int
    ) -> AgentState {
        AgentState(
            runtimeInstanceId: instanceId,
            messages: (0..<messageCount).map { msg($0) },
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: sessionId,
            streamingText: nil,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32000,
            activeTool: nil,
            activeToolCallId: nil,
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: "/tmp/project",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil,
            chatThinkingCapabilities: nil,
            activeSkills: nil,
            skillsVersion: 0
        )
    }

    private func state(skillsVersion: Int, runtimeInstanceId: String? = nil) -> AgentState {
        AgentState(
            runtimeInstanceId: runtimeInstanceId,
            messages: [],
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 1,
            mcpTotal: 2,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: "session-1",
            streamingText: nil,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 1200,
            maxContextTokens: 32000,
            activeTool: nil,
            activeToolCallId: nil,
            availableModels: ["model-a"],
            workspaceSummary: "workspace",
            workspaceRoot: "/tmp/project",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil,
            chatThinkingCapabilities: nil,
            activeSkills: nil,
            skillsVersion: skillsVersion
        )
    }
}
