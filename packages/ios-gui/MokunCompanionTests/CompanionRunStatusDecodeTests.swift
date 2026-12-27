import XCTest
@testable import MokunCompanion
import MokunGUIKit

/// Run-status fields of the broadcast `StateSnapshot` (`ipc/state-broadcaster.ts`):
/// `generationNotice`, `todos`, `activeSkills`, `composerQueue`,
/// `approvalMode`, `contextTokens` / `maxContextTokens`.
final class CompanionRunStatusDecodeTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    func testStateDecodesRunStatusFields() throws {
        let state = try decode("""
        {"sessionId":"s1","generating":false,"generationPhase":"failed",
         "generationNotice":"Rate limited: The provider is limiting requests.",
         "todos":[
           {"id":"t1","content":"Research","status":"completed","kind":"work","obligationEpochId":"e1","current":false},
           {"id":"t2","content":"Write summary","status":"in_progress"}
         ],
         "activeSkills":[{"id":"pdf","name":"PDF"}],
         "composerQueue":[
           {"id":"q1","text":"and add charts","chatMcpServers":[],"queuedAt":1700000000000},
           {"id":"q2","text":"then a summary","imageAttachmentIds":["a1"],"queuedAt":1700000000500,"steerable":false},
           {"id":"q3","text":"use euros","queuedAt":1700000000900,"steer":true,"goal":true,"commandHint":{"kind":"skill"}}
         ],
         "contextTokens":12300,"maxContextTokens":122880}
        """)
        XCTAssertEqual(state.generationNotice, "Rate limited: The provider is limiting requests.")
        XCTAssertEqual(state.todos?.map(\.id), ["t1", "t2"])
        XCTAssertEqual(state.todos?.first?.kind, "work")
        XCTAssertEqual(state.todos?.map(\.isCurrent), [false, true], "no `current` from an older runtime reads as current")
        XCTAssertEqual(state.todos?.last?.status, "in_progress")
        XCTAssertEqual(state.activeSkills, [CompanionActiveSkill(id: "pdf", name: "PDF")])
        XCTAssertEqual(state.composerQueue.map(\.id), ["q1", "q2", "q3"], "FIFO order kept")
        XCTAssertEqual(state.composerQueue.first?.text, "and add charts")
        XCTAssertEqual(state.composerQueue.first?.queuedAt, 1_700_000_000_000)
        XCTAssertEqual(state.composerQueue.map(\.canSteer), [true, false, false],
                       "runtime-unsteerable and already-steering items cannot be steered")
        XCTAssertTrue(state.composerQueue[1].hasAttachments)
        XCTAssertTrue(state.composerQueue[2].isSteering)
        XCTAssertEqual(state.contextTokens, 12_300)
        XCTAssertEqual(state.maxContextTokens, 122_880)

        let notice = try XCTUnwrap(state.terminalNotice)
        XCTAssertEqual(notice.kind, .failed)
        XCTAssertEqual(notice.title, "Rate limited: The provider is limiting requests.",
                       "without a failure row the notice is shown unsplit")
        XCTAssertEqual(state.todoProgress?.progressLabel, "1/2")
        XCTAssertEqual(state.contextUsage?.percent, 10)
    }

    func testContinueFollowsTheRuntimeFlagAndHidesWhileRunning() throws {
        var state = try decode(#"{"sessionId":"s1","generating":false,"generationPhase":"idle","canResumeGeneration":true}"#)
        XCTAssertTrue(state.canContinue)
        XCTAssertFalse(try decode(#"{"sessionId":"s1","generating":false}"#).canContinue,
                       "no flag, no button: the phone has no rule of its own")
        state.apply(patch: try decode(#"{"generating":true}"#))
        XCTAssertFalse(state.canContinue, "hidden the moment a run starts")
        state.apply(patch: try decode(#"{"generating":false,"canResumeGeneration":null}"#))
        XCTAssertFalse(state.canContinue, "an explicit null clears the flag")
        state.apply(patch: try decode(#"{"canResumeGeneration":true}"#))
        XCTAssertTrue(state.canContinue)
    }

    func testThinkingLevelPatchMovesTheEffectiveLevel() throws {
        var state = try decode(#"{"sessionId":"s1","chatThinkingEffective":"low"}"#)
        state.apply(patch: try decode(#"{"chatThinkingEffective":"high"}"#))
        XCTAssertEqual(state.chatThinkingEffective, "high")
    }

    func testEmptyComposerQueueAndMissingOptionalsDecodeAsAbsent() throws {
        // `composerQueue` is always an array (empty when nothing is queued);
        // `generationNotice` / `activeSkills` are omitted when undefined.
        let state = try decode(#"{"sessionId":"s1","generationPhase":"idle","composerQueue":[],"todos":[],"contextTokens":0,"maxContextTokens":0}"#)
        XCTAssertEqual(state.composerQueue, [])
        XCTAssertNil(state.generationNotice)
        XCTAssertNil(state.activeSkills)
        XCTAssertNil(state.terminalNotice)
        XCTAssertNil(state.todoProgress)
        XCTAssertNil(state.contextUsage, "no window known yet")
    }

    func testLegacyComposerQueueShapesDecode() throws {
        // Pre-FIFO runtimes sent one optional object (or null).
        XCTAssertEqual(try decode(#"{"composerQueue":null}"#).composerQueue, [])
        XCTAssertEqual(try decode(#"{"sessionId":"s1"}"#).composerQueue, [])
        let legacy = try decode(#"{"composerQueue":{"text":"and add charts","chatMcpServers":[],"queuedAt":1}}"#)
        XCTAssertEqual(legacy.composerQueue.map(\.text), ["and add charts"])
        XCTAssertNil(legacy.composerQueue.first?.id)
        XCTAssertEqual(legacy.composerQueue.first?.canSteer, false, "no id to steer by")
    }

    func testMalformedQueueEntriesAreDroppedNotTheQueue() throws {
        let state = try decode(#"{"composerQueue":[{"id":"q1","text":"ok"},{"id":"q2"},"junk",{"id":"q3","text":"also ok"}]}"#)
        XCTAssertEqual(state.composerQueue.map(\.id), ["q1", "q3"])
    }

    func testComposerQueuePatchReplacesOnlyWhenPresent() throws {
        var state = try decode(#"{"sessionId":"s1","composerQueue":[{"id":"q1","text":"a"},{"id":"q2","text":"b"}]}"#)
        state.apply(patch: try decode(#"{"generating":true}"#))
        XCTAssertEqual(state.composerQueue.map(\.id), ["q1", "q2"], "absent key leaves the queue")
        state.apply(patch: try decode(#"{"composerQueue":[{"id":"q2","text":"b"}]}"#))
        XCTAssertEqual(state.composerQueue.map(\.id), ["q2"])
        state.apply(patch: try decode(#"{"composerQueue":[]}"#))
        XCTAssertEqual(state.composerQueue, [])
    }

    func testSteerableIsRuntimeOwnedAndDefaultsToTrue() throws {
        let state = try decode("""
        {"composerQueue":[
          {"id":"q1","text":"a","steerable":true},
          {"id":"q2","text":"b","steerable":false},
          {"id":"q3","text":"c"},
          {"id":"q4","text":"d","imageAttachmentIds":["i1"],"steerable":true},
          {"id":"q5","text":"e","steerBlockedReason":"Blocked by a UserPromptSubmit hook"},
          {"id":"q6","text":"f","steerBlockedReason":"  "}
        ]}
        """)
        let queue = state.composerQueue
        XCTAssertEqual(queue.map(\.isSteerable), [true, false, true, true, true, true])
        XCTAssertEqual(queue.map(\.canSteer), [true, false, true, true, true, true],
                       "attachments alone no longer decide steer availability")
        XCTAssertEqual(queue[4].steerBlockedCaption, "Blocked by a UserPromptSubmit hook")
        XCTAssertNil(queue[5].steerBlockedCaption, "blank reason renders nothing")
        XCTAssertNil(queue[0].steerBlockedCaption)
    }

    func testComposerQueuePatchCarriesSteerFields() throws {
        var state = try decode(#"{"sessionId":"s1","composerQueue":[{"id":"q1","text":"a"}]}"#)
        state.apply(patch: try decode(
            #"{"composerQueue":[{"id":"q1","text":"a","steerable":false,"steerBlockedReason":"hook said no"}]}"#))
        XCTAssertEqual(state.composerQueue.first?.isSteerable, false)
        XCTAssertEqual(state.composerQueue.first?.steerBlockedCaption, "hook said no")
        state.apply(patch: try decode(#"{"composerQueue":null}"#))
        XCTAssertEqual(state.composerQueue, [], "explicit null clears")
    }

    func testComposerQueueParamsAndSteerRefusalCopy() {
        XCTAssertTrue(CompanionAPI.composerQueueParams(id: nil).isEmpty)
        XCTAssertTrue(CompanionAPI.composerQueueParams(id: "").isEmpty)
        XCTAssertEqual(CompanionAPI.composerQueueParams(id: "q1")["id"] as? String, "q1")
        XCTAssertTrue(CompanionAPI.sessionScopedMethods.contains("steerComposerQueue"))
        XCTAssertTrue(ComposerQueueList.steerRefusalText("attachments_after_run").contains("attachments"))
        for reason in ["command_after_run", "goal_after_run", "mcp_servers_after_run"] {
            XCTAssertTrue(ComposerQueueList.steerRefusalText(reason).contains("after the current task"), reason)
        }
    }

    func testPlanCardOnlyOnTheNewestMarkedTurnInPlanMode() {
        func message(_ id: String, marked: Bool) -> ChatMessage {
            ChatMessage(
                id: id, role: "assistant", text: "Plan", reasoning: nil, createdAt: nil, order: nil,
                planApproval: marked ? true : nil)
        }
        let messages = [message("a", marked: true), message("b", marked: false), message("c", marked: true)]
        XCTAssertEqual(PlanApprovalVisibility.answerableMessageId(in: messages, approvalMode: .plan), "c")
        for mode: CompanionApprovalMode? in [.ask, .acceptEdits, .fullAuto, nil] {
            XCTAssertNil(PlanApprovalVisibility.answerableMessageId(in: messages, approvalMode: mode))
        }
    }

    func testApprovalModeDecodesTolerantly() throws {
        XCTAssertEqual(try decode(#"{"approvalMode":"ask"}"#).approvalMode, .ask)
        XCTAssertEqual(try decode(#"{"approvalMode":"accept-edits"}"#).approvalMode, .acceptEdits)
        XCTAssertEqual(try decode(#"{"approvalMode":"full-auto"}"#).approvalMode, .fullAuto)
        XCTAssertEqual(try decode(#"{"approvalMode":"plan"}"#).approvalMode, .plan)
        // Missing, null, unknown future mode or a wrong type → runtime default,
        // and never a dropped frame.
        XCTAssertEqual(try decode(#"{"sessionId":"s1"}"#).approvalMode, .acceptEdits)
        XCTAssertEqual(try decode(#"{"approvalMode":null}"#).approvalMode, .acceptEdits)
        XCTAssertEqual(try decode(#"{"approvalMode":"yolo"}"#).approvalMode, .acceptEdits)
        let odd = try decode(#"{"sessionId":"s1","messages":[],"approvalMode":3}"#)
        XCTAssertEqual(odd.approvalMode, .acceptEdits)
        XCTAssertNotNil(odd.messages)
    }

    func testApprovalModeSurvivesPatchesWithoutTheKey() throws {
        var state = try decode(#"{"sessionId":"s1","approvalMode":"plan"}"#)
        state.apply(patch: try decode(#"{"generating":true}"#))
        XCTAssertEqual(state.approvalMode, .plan, "a patch without the key must not reset to the default")
        state.apply(patch: try decode(#"{"approvalMode":"full-auto"}"#))
        XCTAssertEqual(state.approvalMode, .fullAuto)
    }

    func testApprovalModeWireValuesLabelsAndParams() {
        XCTAssertEqual(CompanionApprovalMode.allCases.map(\.rawValue),
                       ["ask", "accept-edits", "full-auto", "plan"])
        XCTAssertEqual(CompanionApprovalMode.allCases.map(\.label),
                       ["Ask before edits", "Accept edits", "Full auto", "Plan"])
        XCTAssertEqual(CompanionAPI.approvalModeParams(.fullAuto)["mode"] as? String, "full-auto")
        XCTAssertTrue(CompanionAPI.sessionScopedMethods.contains("setApprovalMode"))
    }

    func testActionReplyRefusalMapping() throws {
        func reply(_ json: String) throws -> CompanionAPI.ActionReply {
            try JSONDecoder().decode(CompanionAPI.ActionReply.self, from: Data(json.utf8))
        }
        XCTAssertNil(CompanionAPI.ActionReply.refusal(of: try reply(#"{"result":{"success":true}}"#)))
        XCTAssertEqual(
            CompanionAPI.ActionReply.refusal(of: try reply(#"{"result":{"success":false,"reason":"mode must be ask|accept-edits|full-auto|plan"}}"#)),
            "mode must be ask|accept-edits|full-auto|plan")
        XCTAssertEqual(CompanionAPI.ActionReply.refusal(of: try reply(#"{"result":{"success":false}}"#)), "refused")
        XCTAssertEqual(CompanionAPI.ActionReply.refusal(of: nil), "no_reply")
    }

    func testPlanApprovalMarkerDecodesTolerantly() throws {
        let marked = try decode("""
        {"sessionId":"s1","messages":[{"id":"a1","role":"assistant","text":"Plan: split it","planApproval":true}]}
        """)
        XCTAssertEqual(marked.messages?.first?.planApproval, true)
        let plain = try decode("""
        {"sessionId":"s1","messages":[{"id":"a1","role":"assistant","text":"Done"}]}
        """)
        XCTAssertNil(plain.messages?.first?.planApproval)
    }

    func testPlanApprovalParamsAndScopedMethod() {
        let approve = CompanionAPI.planApprovalParams(
            messageId: "a1", decision: .approve, feedback: nil)
        XCTAssertEqual(approve["decision"] as? String, "approve")
        XCTAssertEqual(approve["messageId"] as? String, "a1")
        XCTAssertNil(approve["feedback"])
        let feedback = CompanionAPI.planApprovalParams(
            messageId: nil, decision: .requestChanges, feedback: "Add a rollback step.")
        XCTAssertEqual(feedback["decision"] as? String, "request_changes")
        XCTAssertNil(feedback["messageId"])
        XCTAssertEqual(feedback["feedback"] as? String, "Add a rollback step.")
        XCTAssertTrue(CompanionAPI.sessionScopedMethods.contains("resolvePlanApproval"))
    }

    func testMalformedRunStatusFieldsDoNotDropTheFrame() throws {
        let state = try decode("""
        {"sessionId":"s1","messages":[],"todos":[{"content":"no id"}],
         "activeSkills":"pdf","composerQueue":{"queuedAt":1},"contextTokens":"many"}
        """)
        XCTAssertEqual(state.sessionId, "s1")
        XCTAssertNotNil(state.messages)
        XCTAssertNil(state.todos)
        XCTAssertNil(state.activeSkills)
        XCTAssertEqual(state.composerQueue, [])
        XCTAssertNil(state.contextTokens)
    }

    func testStoppedPhaseWithoutNoticeStillShowsStopped() throws {
        let state = try decode(#"{"generating":false,"generationPhase":"stopped"}"#)
        XCTAssertEqual(state.terminalNotice?.kind, .stopped)
        XCTAssertEqual(state.terminalNotice?.title, "Stopped")
        XCTAssertNil(try decode(#"{"generating":true,"generationPhase":"stopped"}"#).terminalNotice)
    }

    func testStateFixtureCarriesContextLimit() throws {
        let fixture = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Fixtures/state.json")
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(contentsOf: fixture))
        XCTAssertEqual(state.todos, [])
        XCTAssertEqual(state.composerQueue, [])
        XCTAssertEqual(state.approvalMode, .acceptEdits)
        XCTAssertEqual(state.maxContextTokens, 122_880)
    }

    func testFailureRowOfTheTurnNamesTheNoticeCard() throws {
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(#"""
        {"generating":false,"generationPhase":"failed","generationNotice":"Server not reachable: start it.",
         "messages":[
           {"id":"u1","role":"user","text":"Hello"},
           {"id":"s1","role":"system","text":"Server not reachable: start it.","noticeKind":"run_failed",
            "noticeArgs":{"errorKind":"provider_unreachable","detail":"x","title":"Server not reachable",
                          "summary":"Start it and try again.","icon":"offline"}}]}
        """#.utf8))
        let notice = try XCTUnwrap(state.terminalNotice)
        XCTAssertEqual(notice.title, "Server not reachable")
        XCTAssertEqual(notice.detail, "Start it and try again.")
        XCTAssertEqual(notice.symbolName, "wifi.exclamationmark")
    }
}
