import XCTest
@testable import Mokun

@MainActor
final class MokunAPIServiceOptimisticSwitchTests: XCTestCase {
    override func tearDown() async throws {
        let service = MokunAPIService.shared
        service.settleOptimisticSwitch()
        service.currentState = nil
        service.sessionMessageCache = [:]
        service.sessionCacheAccessOrder = []
        service.cachedSessions = nil
        service.incognitoSessionIds = []
        try await super.tearDown()
    }

    func testPaintReplacesSessionAndMessagesFromCache() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 3)
        service.sessionMessageCache["s2"] = (10..<12).map { msg($0) }

        service.beginOptimisticSwitch(to: "s2")
        XCTAssertTrue(service.paintOptimisticSwitch(to: "s2"))

        XCTAssertEqual(service.currentState?.sessionId, "s2")
        XCTAssertEqual(service.currentState?.messages.map(\.id), ["m10", "m11"])
    }

    func testPaintClearsLiveFieldsOfTheOldSession() throws {
        let service = MokunAPIService.shared
        var template = state(sessionId: "s1", messageCount: 1)
        template.generating = true
        template.generationPhase = "tools"
        template.streamingText = "partial"
        template.isLoading = true
        template.activeTool = "read_file"
        template.isPaused = true
        template.tokensPerSecond = 42
        template.composerQueue = [ComposerQueueItem(id: "q1", text: "next")]
        template.sessionChatMcpServers = ["notes"]
        template.workingFolder = "/tmp/old-chat"
        service.currentState = template
        service.sessionMessageCache["s2"] = [msg(5)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")

        let painted = try XCTUnwrap(service.currentState)
        XCTAssertFalse(painted.generating)
        XCTAssertNil(painted.generationPhase)
        XCTAssertNil(painted.streamingText)
        XCTAssertFalse(painted.isLoading)
        XCTAssertNil(painted.activeTool)
        XCTAssertFalse(painted.isPaused)
        XCTAssertNil(painted.tokensPerSecond)
        XCTAssertTrue(painted.composerQueue.isEmpty)
        XCTAssertTrue(painted.sessionChatMcpServers.isEmpty)
        XCTAssertNil(painted.workingFolder)
    }

    func testPaintCacheMissLeavesTranscriptUntouched() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 2)

        service.beginOptimisticSwitch(to: "s2")
        XCTAssertFalse(service.paintOptimisticSwitch(to: "s2"))

        // No paint, but the gate is up — patches for s1 stay dropped.
        XCTAssertEqual(service.currentState?.sessionId, "s1")
        XCTAssertEqual(service.pendingSwitchSessionId, "s2")
    }

    func testRollbackRestoresThePreSwitchSnapshot() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 3)
        service.sessionMessageCache["s2"] = [msg(9)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")
        XCTAssertEqual(service.currentState?.sessionId, "s2")

        service.rollbackOptimisticSwitch()
        XCTAssertEqual(service.currentState?.sessionId, "s1")
        XCTAssertEqual(service.currentState?.messages.count, 3)
        XCTAssertNil(service.pendingSwitchSessionId)
    }

    func testRollbackAfterSettleIsANoOp() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 1)
        service.sessionMessageCache["s2"] = [msg(4)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")
        // The matching state frame arrived before the RPC failure surfaced.
        service.settleOptimisticSwitch()

        service.rollbackOptimisticSwitch()
        XCTAssertEqual(service.currentState?.sessionId, "s2", "A settled switch must not revert")
    }

    func testChainedSwitchKeepsTheOriginalSnapshot() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 2)
        service.sessionMessageCache["s2"] = [msg(7)]
        service.sessionMessageCache["s3"] = [msg(8)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")
        service.beginOptimisticSwitch(to: "s3")
        service.paintOptimisticSwitch(to: "s3")
        XCTAssertEqual(service.currentState?.sessionId, "s3")

        service.rollbackOptimisticSwitch()
        XCTAssertEqual(service.currentState?.sessionId, "s1", "Rollback restores the chain's origin")
    }

    func testPaintAdoptsWorkspaceRootFromSessionCatalog() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 1)
        service.sessionMessageCache["s2"] = [msg(3)]
        service.cachedSessions = [
            SessionSummary(
                id: "s2",
                title: "Other",
                updatedAt: 0,
                messageCount: 1,
                projectName: nil,
                workspaceRoot: "/tmp/other-project"
            )
        ]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")

        XCTAssertEqual(service.currentState?.workspaceRoot, "/tmp/other-project")
    }

    func testDroppedPatchesAreCountedWhilePending() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 0)

        service.beginOptimisticSwitch(to: "s2")
        service.receiveStatePatch(["streamingTextAppend": "tok"])
        XCTAssertEqual(service.droppedPatchesWhilePending, 1)
        XCTAssertNil(service.currentState?.streamingText)

        service.settleOptimisticSwitch()
        XCTAssertEqual(service.droppedPatchesWhilePending, 0)
    }

    func testPatchesApplyAgainAfterSettle() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 0)

        service.beginOptimisticSwitch(to: "s2")
        service.settleOptimisticSwitch()
        service.receiveStatePatch(["streamingText": "live"])

        XCTAssertEqual(service.currentState?.streamingText, "live")
    }

    func testFullStateForOldSessionIsRejectedWhilePending() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 0)

        service.beginOptimisticSwitch(to: "s2")
        XCTAssertEqual(service.gateFullState(sessionId: "s1"), .drop)
        XCTAssertEqual(service.pendingSwitchSessionId, "s2", "A stale frame must not settle the switch")
    }

    func testFullStateForPendingSessionSettlesAndApplies() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 0)

        service.beginOptimisticSwitch(to: "s2")
        XCTAssertEqual(service.gateFullState(sessionId: "s2"), .settle)
        XCTAssertNil(service.pendingSwitchSessionId)
        XCTAssertEqual(service.gateFullState(sessionId: "s2"), .apply, "Later frames merge as usual")
    }

    func testReopeningTheFocusedChatOpensNoGate() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 2)

        XCTAssertFalse(service.beginOptimisticSwitch(to: "s1"))
        XCTAssertNil(service.pendingSwitchSessionId)
        service.receiveStatePatch(["streamingText": "live"])
        XCTAssertEqual(service.currentState?.streamingText, "live", "Patches keep flowing")
    }

    func testChainBackToTheFocusedChatStillGates() {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 2)

        XCTAssertTrue(service.beginOptimisticSwitch(to: "s2"))
        XCTAssertTrue(service.beginOptimisticSwitch(to: "s1"), "The pending step needs the last frame")
        XCTAssertEqual(service.pendingSwitchSessionId, "s1")
    }

    func testPaintDropsWireFlagsOfTheOldSession() {
        let service = MokunAPIService.shared
        var old = state(sessionId: "s1", messageCount: 1)
        old.incognito = true
        old.transcriptOlderAvailable = true
        service.currentState = old
        service.sessionMessageCache["s2"] = [msg(5)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")

        XCTAssertEqual(service.currentState?.incognito, false)
        XCTAssertEqual(service.currentState?.transcriptOlderAvailable, false)
    }

    func testPaintResetsSessionBoundFieldsInsteadOfCopyingTheOldChat() throws {
        let service = MokunAPIService.shared
        var old = state(sessionId: "s1", messageCount: 1)
        old.approvalMode = .plan
        old.contextTokens = 777
        service.currentState = old
        service.sessionMessageCache["s2"] = [msg(5)]

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")

        let painted = try XCTUnwrap(service.currentState)
        XCTAssertEqual(painted.approvalMode, .runtimeDefault)
        XCTAssertEqual(painted.contextTokens, 0)
        XCTAssertTrue(painted.attachments.isEmpty)
        XCTAssertNil(painted.submitTopic)
        XCTAssertNil(painted.taskBudget)
        XCTAssertNil(painted.usageLedger)
    }

    func testPaintTakesIncognitoFromWhatTheClientKnowsAboutTheTarget() {
        let service = MokunAPIService.shared
        var old = state(sessionId: "s1", messageCount: 1)
        old.incognito = true
        service.currentState = old
        service.sessionMessageCache["ghost"] = [msg(5)]
        service.sessionMessageCache["saved"] = [msg(6)]
        service.incognitoSessionIds = ["ghost", "saved"]
        service.cachedSessions = [
            SessionSummary(
                id: "saved", title: nil, updatedAt: 0, messageCount: 1,
                projectName: nil, workspaceRoot: nil
            )
        ]

        service.beginOptimisticSwitch(to: "ghost")
        service.paintOptimisticSwitch(to: "ghost")
        XCTAssertEqual(service.currentState?.incognito, true, "last frame of the chat said incognito")

        service.settleOptimisticSwitch()
        service.currentState = old
        service.beginOptimisticSwitch(to: "saved")
        service.paintOptimisticSwitch(to: "saved")
        XCTAssertEqual(service.currentState?.incognito, false, "a chat in the saved list is never incognito")
    }

    func testSettlingFrameKeepsExpandedOlderPagesAndReplacesFromItsFirstRow() throws {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 1)
        service.sessionMessageCache["s2"] = (0..<10).map { msg($0) }

        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")
        // Rows 6 and 8 were deleted while the patches were dropped.
        var frame = state(sessionId: "s2", messageCount: 0)
        frame.messages = [7, 9, 10].map { msg($0) }
        frame.transcriptOlderAvailable = true
        service.settleOptimisticSwitch()
        service.applySettlingFrame(frame)

        let ids = try XCTUnwrap(service.currentState).messages.map(\.id)
        XCTAssertEqual(ids, ["m0", "m1", "m2", "m3", "m4", "m5", "m6", "m7", "m9", "m10"])
        XCTAssertEqual(service.sessionMessageCache["s2"]?.map(\.id), ids, "the cache keeps the whole transcript")
    }

    func testEmptyBudgetFitFrameKeepsThePaintedChat() {
        let local = (0..<4).map { msg($0) }
        XCTAssertEqual(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: [], olderAvailable: true).map(\.id),
            ["m0", "m1", "m2", "m3"]
        )
        XCTAssertTrue(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: [], olderAvailable: false).isEmpty,
            "a genuinely empty chat clears"
        )
    }

    func testSettlingFrameDropsAStaleLocalThatDoesNotReachIt() {
        let local = (0..<10).map { msg($0) }
        let incoming = (300..<420).map { msg($0) }
        XCTAssertEqual(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: incoming, olderAvailable: true).map(\.order),
            Array(300..<420)
        )
    }

    func testSettlingFrameKeepsOlderLocalRowsWhenLocalReachesIt() {
        let local = (0..<10).map { msg($0) }
        let incoming = (8..<14).map { msg($0) }
        XCTAssertEqual(
            AgentStateMerge.messagesApplyingFrame(local: local, incoming: incoming, olderAvailable: true).map(\.order),
            Array(0..<14)
        )
    }

    func testSettlingFrameWithoutPaintTakesTheFrameAsIs() throws {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 3)
        var frame = state(sessionId: "s2", messageCount: 0)
        frame.messages = [msg(20), msg(21)]

        service.beginOptimisticSwitch(to: "s2")
        service.settleOptimisticSwitch()
        service.applySettlingFrame(frame)

        XCTAssertEqual(try XCTUnwrap(service.currentState).messages.map(\.id), ["m20", "m21"])
    }

    func testSettlingFrameWithTheSameRowsLeavesTheEpochAlone() {
        let service = paintedChatAwaitingItsFrame(rows: 4)
        let epoch = service.historyEpoch
        var frame = state(sessionId: "s2", messageCount: 0)
        frame.messages = (0..<4).map { msg($0) }
        service.settleOptimisticSwitch()
        service.applySettlingFrame(frame)
        XCTAssertEqual(service.historyEpoch, epoch, "identical rows must not rebuild the timeline a second time")
    }

    func testSettlingFrameWithAnExtraChangedOrDeletedRowMovesTheEpoch() {
        for rows in [[0, 1, 2, 3, 4], [0, 1, 3], [0, 1, 2, 3]] {
            let service = paintedChatAwaitingItsFrame(rows: 4)
            let epoch = service.historyEpoch
            var frame = state(sessionId: "s2", messageCount: 0)
            frame.messages = rows.map { msg($0, text: rows.count == 4 ? "edited \($0)" : nil) }
            service.settleOptimisticSwitch()
            service.applySettlingFrame(frame)
            XCTAssertGreaterThan(service.historyEpoch, epoch, "rows \(rows) differ from the painted chat")
        }
    }

    func testSettlingFrameWithAnotherWorkspaceRootMovesTheEpoch() {
        let service = paintedChatAwaitingItsFrame(rows: 4)
        let epoch = service.historyEpoch
        var frame = state(sessionId: "s2", messageCount: 0)
        frame.messages = (0..<4).map { msg($0) }
        frame.workspaceRoot = "/projects/notes-app"
        service.settleOptimisticSwitch()
        service.applySettlingFrame(frame)
        XCTAssertGreaterThan(service.historyEpoch, epoch, "the timeline resolves paths against the root")
    }

    private func paintedChatAwaitingItsFrame(rows: Int) -> MokunAPIService {
        let service = MokunAPIService.shared
        service.currentState = state(sessionId: "s1", messageCount: 1)
        service.sessionMessageCache["s2"] = (0..<rows).map { msg($0) }
        service.beginOptimisticSwitch(to: "s2")
        service.paintOptimisticSwitch(to: "s2")
        return service
    }

    private func msg(_ i: Int, text: String? = nil) -> StoreMessage {
        let json = "{\"id\":\"m\(i)\",\"order\":\(i),\"role\":\"user\",\"text\":\"\(text ?? "m\(i)")\",\"createdAt\":0}"
        return try! JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
    }

    private func state(sessionId: String, messageCount: Int) -> AgentState {
        AgentState(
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
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: "/tmp/project",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }
}
