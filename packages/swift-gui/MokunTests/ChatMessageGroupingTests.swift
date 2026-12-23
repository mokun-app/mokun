import MokunGUIKit
import XCTest
@testable import Mokun

final class ChatMessageGroupingTests: XCTestCase {
    func testGroupsAdjacentReasoningOnlyAssistantAndToolsIntoWorkActivity() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Fix it"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "Looking around"),
            message(id: "t1", order: 2, role: .tool, text: "✓ Read file", toolName: "workspace_read"),
            message(id: "a2", order: 3, role: .assistant, text: "Done")
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.count, 3)
        guard case .workActivity(let block) = blocks[1] else {
            return XCTFail("Expected reasoning/tool sequence to coalesce into work activity")
        }
        XCTAssertEqual(block.id, "work_a1")
        XCTAssertEqual(block.messageIds, ["a1", "t1"])
    }

    func testCoalescesToolOnlyTurnIntoSingleWorkActivity() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Parrot facts"),
            message(id: "t1", order: 1, role: .tool, text: "✓ Searched", toolName: "web_search", toolCallId: "call-1"),
            message(id: "t2", order: 2, role: .tool, text: "✓ Widget", toolName: "create_inline_widget", toolCallId: "call-2"),
            message(id: "a1", order: 3, role: .assistant, text: "Here are five facts.")
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.count, 3)
        guard case .workActivity(let block) = blocks[1] else {
            return XCTFail("Expected consecutive tools to coalesce into one work activity block")
        }
        XCTAssertEqual(block.items.count, 1)
        guard case .tools(let toolMessages) = block.items[0] else {
            return XCTFail("Expected merged tool messages")
        }
        XCTAssertEqual(toolMessages.map(\.id), ["t1", "t2"])
    }

    func testOnlyOwningTurnIsMarkedLive() {
        let live = WorkActivityBlock(
            id: "work_live_t2",
            items: [.tools([
                message(id: "t2", order: 3, role: .tool, text: "⚙", toolName: "web_search", toolCallId: "c2")
            ])],
            activeToolName: "web_search"
        )
        let finishedTurn = ConversationTurnPresentation(items: [
            .workActivity(WorkActivityPresentation(block: WorkActivityBlock(
                id: "work_t1",
                items: [.tools([
                    message(id: "t1", order: 1, role: .tool, text: "✓", toolName: "web_search", toolCallId: "c1")
                ])]
            ))),
            .assistant(AssistantMessagePresentation(
                message: message(id: "a1", order: 2, role: .assistant, text: "Done"),
                precedingUserMessage: nil,
                citations: [],
                markdownText: "Done",
                copyText: "Done",
                footerTimestamp: ""
            ))
        ])
        let liveTurn = ConversationTurnPresentation(items: [
            .workActivity(WorkActivityPresentation(block: live))
        ])

        XCTAssertFalse(turnOwnsLiveWork(finishedTurn, liveWork: live, isLastVisual: false))
        XCTAssertTrue(turnOwnsLiveWork(liveTurn, liveWork: live, isLastVisual: true))
    }

    func testBuildLiveWorkActivityBlockWhileGenerating() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Build dashboard"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "Planning layout"),
            message(id: "t1", order: 2, role: .tool, text: "⚙ Writing files...", toolName: "workspace_write")
        ]

        let live = buildLiveWorkActivityBlock(messages: messages, generating: true)
        XCTAssertNotNil(live)
        XCTAssertEqual(live?.messageIds, ["a1", "t1"])
    }

    func testBuildLiveWorkActivityBlockShowsActiveToolBeforeToolResult() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Search the web")
        ]

        let live = buildLiveWorkActivityBlock(
            messages: messages,
            generating: true,
            activeTool: "web_search"
        )

        XCTAssertNotNil(live)
        XCTAssertEqual(live?.id, "work_live_tool_web_search")
        XCTAssertEqual(live?.messageIds, [])
        XCTAssertEqual(live?.activeToolName, "web_search")
    }

    func testBuildLiveWorkActivityBlockCarriesActiveToolWithExistingWorkItems() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Build dashboard"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "Planning layout")
        ]

        let live = buildLiveWorkActivityBlock(
            messages: messages,
            generating: true,
            activeTool: "workspace_write"
        )

        XCTAssertEqual(live?.messageIds, ["a1"])
        XCTAssertEqual(live?.activeToolName, "workspace_write")
    }

    func testKeepsLiveWorkTimelineWhileAnswerStreams() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Create presentation"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "Planning slides"),
            message(
                id: "t1",
                order: 2,
                role: .tool,
                text: "⚙ Creating presentation...",
                toolName: "create_presentation",
                toolCallId: "call-1"
            )
        ]
        let cached = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let live = buildLiveWorkActivityBlock(
            messages: messages,
            generating: true,
            activeTool: "create_presentation"
        )

        let visible = ChatVisualTimelinePlan.build(
            cachedBlocks: cached,
            loadedCount: 80,
            liveWork: live,
            isGenerating: true,
            suppressLiveWorkInTimeline: false
        )

        XCTAssertTrue(visualItemsContainWork(visible.visualItems))
    }

    func testBuildLiveWorkActivityBlockContinuesAfterIntermediateProseWhileGenerating() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Fix it"),
            message(id: "a1", order: 1, role: .assistant, text: "Let me inspect the repo."),
            message(id: "a2", order: 2, role: .assistant, text: "", reasoning: "Need to read files"),
            message(id: "t1", order: 3, role: .tool, text: "⚙ Reading...", toolName: "workspace_read", toolCallId: "call-1")
        ]

        let live = buildLiveWorkActivityBlock(messages: messages, generating: true)
        XCTAssertNotNil(live)
        XCTAssertEqual(live?.messageIds, ["a2", "t1"])
    }

    func testMergesPlaceholderAndResultSplitByThinkingIntoOneAction() {
        // Real-world docx flow: placeholder tool message, thinking, result.
        // The placeholder and result share a toolCallId and must collapse into
        // ONE action row (status Done) instead of two rows with one spinning.
        let messages = [
            message(id: "u1", order: 1, role: .user, text: "Erstell mir ein Word Dokument"),
            message(id: "a1", order: 2, role: .assistant, text: "", reasoning: "Building the blocks"),
            message(
                id: "t1",
                order: 3,
                role: .tool,
                text: "⚙ creating Word document...",
                toolName: "create_document",
                toolCallId: "626826061"
            ),
            message(
                id: "t2",
                order: 4,
                role: .tool,
                text: "{\"success\":true,\"path\":\"artifacts/doc.docx\"}",
                toolName: "create_document",
                toolCallId: "626826061"
            ),
            message(id: "a2", order: 5, role: .assistant, text: "Fertig!")
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.count, 3)
        guard case .workActivity(let block) = blocks[1] else {
            return XCTFail("Expected one work activity block, got \(blocks.map(\.id))")
        }
        // One merged action (the result payload) + one thought — not two actions.
        XCTAssertEqual(block.messageIds, ["a1", "t2"])
        let toolItems = block.items.compactMap { item -> [StoreMessage]? in
            if case .tools(let messages) = item { return messages }
            return nil
        }
        XCTAssertEqual(toolItems.count, 1)
        XCTAssertEqual(toolItems[0].map(\.id), ["t2"])
        XCTAssertEqual(toolStatus(for: toolItems[0][0]), "Done")
    }

    func testMergeToolCallMessagesDoesNotMergeAcrossTurns() {
        // Some models reuse ids like "call_1" every turn — merging across user
        // messages would swallow unrelated actions.
        let messages = [
            message(id: "t1", order: 1, role: .tool, text: "✓ Read a.txt", toolName: "workspace_read", toolCallId: "call_1"),
            message(id: "u1", order: 2, role: .user, text: "Now the other file"),
            message(id: "t2", order: 3, role: .tool, text: "⚙ Reading b.txt...", toolName: "workspace_read", toolCallId: "call_1")
        ]

        XCTAssertEqual(mergeToolCallMessages(messages).map(\.id), ["t1", "u1", "t2"])
    }

    func testLiveWorkDoesNotDuplicateTimelineToolGroups() {
        // While generating (no streamed answer yet, suppress = false) the live
        // "Working on it…" block and the timeline must not both render the
        // same tool call.
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Create document"),
            message(
                id: "t1",
                order: 1,
                role: .tool,
                text: "⚙ creating Word document...",
                toolName: "create_document",
                toolCallId: "call-9"
            )
        ]
        let cached = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let live = buildLiveWorkActivityBlock(
            messages: messages,
            generating: true,
            activeTool: "create_document"
        )

        let plan = ChatVisualTimelinePlan.build(
            cachedBlocks: cached,
            loadedCount: 80,
            liveWork: live,
            isGenerating: true,
            suppressLiveWorkInTimeline: false
        )

        let itemsWithT1 = plan.visualItems.filter { $0.messageIds.contains("t1") }
        XCTAssertEqual(itemsWithT1.count, 1, "tool call must render exactly once, got \(plan.visualItems.map(\.id))")
    }

    func testLiveThinkingNotDuplicatedOntoReasoningOnlyAssistant() {
        // Scar 6: long-think handoff commits the assistant while generating is
        // still true — live work must not re-append the same thinking message.
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Build a game"),
            message(
                id: "a1",
                order: 1,
                role: .assistant,
                text: "",
                reasoning: String(repeating: "plan ", count: 500)
            )
        ]
        let cached = ChatTimelineBuilder(mode: .chat).build(messages: messages)
        let live = buildLiveWorkActivityBlock(messages: messages, generating: true)
        XCTAssertEqual(live?.messageIds, ["a1"])

        let plan = ChatVisualTimelinePlan.build(
            cachedBlocks: cached,
            loadedCount: 80,
            liveWork: live,
            isGenerating: true,
            suppressLiveWorkInTimeline: false
        )
        let a1Hits = plan.visualItems.filter { $0.messageIds.contains("a1") }
        XCTAssertEqual(a1Hits.count, 1, "assistant thinking must appear once, got \(plan.visualItems.map(\.id))")
        XCTAssertFalse(visualItemsContainWork(plan.visualItems))
    }

    func testToolActivityDedupesPreviewAndResultByToolCallId() {
        let messages = [
            message(
                id: "t1",
                order: 1,
                role: .tool,
                text: "⚙ Creating presentation...",
                toolName: "create_presentation",
                toolCallId: "call-1"
            ),
            message(
                id: "t2",
                order: 2,
                role: .tool,
                text: "✓ Created artifacts/presentations/demo.pptx",
                toolName: "create_presentation",
                toolCallId: "call-1"
            )
        ]

        let deduped = dedupedActivityMessages(messages)

        XCTAssertEqual(deduped.map(\.id), ["t2"])
    }

    func testStructuredToolEnvelopeReasoningDoesNotRenderAsThinking() {
        let envelope = """
        {
          "reasoning": "Need to create the file.",
          "tool_calls": [
            { "tool": "workspace_write", "arguments": { "path": "arena-game.html" } }
          ],
          "final_message": null
        }
        """
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Build game"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: envelope)
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.map(\.id), ["u_u1"])
        XCTAssertNil(buildLiveWorkActivityBlock(messages: messages, generating: true))
    }

    func testLiveWorkActivityBlockClearsAfterFinalAnswer() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Build dashboard"),
            message(id: "a1", order: 1, role: .assistant, text: "", reasoning: "Planning layout"),
            message(id: "t1", order: 2, role: .tool, text: "✓ Done", toolName: "workspace_write"),
            message(id: "a2", order: 3, role: .assistant, text: "Here is the dashboard")
        ]

        XCTAssertNil(buildLiveWorkActivityBlock(messages: messages, generating: true))
    }

    func testHidesSessionRestoredSystemMessages() {
        let messages = [
            message(id: "s1", order: 0, role: .system, text: "↩ Session restored from earlier"),
            message(id: "u1", order: 1, role: .user, text: "Hello"),
            message(id: "s2", order: 2, role: .system, text: "↩ Session restored from latest")
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.map(\.id), ["u_u1"])
    }

    func testHidesLegacyPausedEnterSystemMessage() {
        let messages = [
            message(id: "s1", order: 0, role: .system, text: "Generation paused by user. Press [Enter] to resume."),
            message(id: "u1", order: 1, role: .user, text: "Hello")
        ]

        let blocks = groupMessages(messages)

        XCTAssertEqual(blocks.map(\.id), ["u_u1"])
    }

    func testGroupsSubAgentProgressByNameIntoExpandableRail() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Split CSS"),
            message(
                id: "s1",
                order: 1,
                role: .system,
                text: "▶ Sub-agent started: Glyph — Extract style.css"
            ),
            message(id: "p1", order: 2, role: .system, text: "▸ [Glyph]: workspace_create(style.css)"),
            message(id: "p2", order: 3, role: .system, text: "▸ [Glyph]: workspace_replace(index.html)"),
            message(
                id: "s2",
                order: 4,
                role: .system,
                text: "▶ Sub-agent started: Quill — Verify layout"
            ),
            message(id: "p3", order: 5, role: .system, text: "▸ [Quill]: workspace_read(index.html)"),
            message(id: "e1", order: 6, role: .system, text: "✓ Sub-agent completed: Glyph"),
            message(id: "e2", order: 7, role: .system, text: "✓ Sub-agent completed: Quill")
        ]

        let blocks = groupMessages(messages)
        XCTAssertEqual(blocks.count, 3)

        guard case .subAgent(let glyphName, _, let glyphContent, let glyphEnd) = blocks[1] else {
            return XCTFail("Expected Glyph sub-agent block")
        }
        XCTAssertEqual(glyphName, "Glyph")
        XCTAssertEqual(glyphContent.map(\.id), ["p1", "p2"])
        XCTAssertEqual(glyphEnd?.id, "e1")

        guard case .subAgent(let quillName, _, let quillContent, let quillEnd) = blocks[2] else {
            return XCTFail("Expected Quill sub-agent block")
        }
        XCTAssertEqual(quillName, "Quill")
        XCTAssertEqual(quillContent.map(\.id), ["p3"])
        XCTAssertEqual(quillEnd?.id, "e2")
    }

    func testSubAgentProgressWithoutStartNoticeStaysVisible() {
        // A transcript window that opens after the start notice used to claim
        // the progress rows into a dictionary that is only ever rendered via a
        // start notice — the rows vanished entirely.
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Split CSS"),
            message(id: "p1", order: 2, role: .system, text: "▸ [Glyph]: workspace_create(style.css)"),
            message(id: "e1", order: 6, role: .system, text: "✓ Sub-agent completed: Glyph")
        ]

        let blocks = groupMessages(messages)

        // Both rows must remain visible as plain system rows.
        XCTAssertTrue(blocks.contains { block in
            if case .system(let m) = block { return m.id == "p1" }
            return false
        })
        XCTAssertTrue(blocks.contains { block in
            if case .system(let m) = block { return m.id == "e1" }
            return false
        })
    }

    func testSequentialSameNameSubAgentsKeepTheirOwnEndNotices() {
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Run twice"),
            message(id: "s1", order: 1, role: .system, text: "▶ Sub-agent started: Scout — first"),
            message(id: "e1", order: 2, role: .system, text: "✗ Sub-agent failed: Scout"),
            message(id: "s2", order: 3, role: .system, text: "▶ Sub-agent started: Scout — retry"),
            message(id: "p2", order: 4, role: .system, text: "▸ [Scout]: workspace_read(a.md)"),
            message(id: "e2", order: 5, role: .system, text: "✓ Sub-agent completed: Scout")
        ]

        let blocks = groupMessages(messages)
        XCTAssertEqual(blocks.count, 3)

        guard case .subAgent(_, _, _, let firstEnd) = blocks[1] else {
            return XCTFail("Expected first Scout block")
        }
        XCTAssertEqual(firstEnd?.id, "e1", "failed rerun must not inherit the retry's success notice")

        guard case .subAgent(_, _, let secondContent, let secondEnd) = blocks[2] else {
            return XCTFail("Expected retry Scout block")
        }
        XCTAssertEqual(secondContent.map(\.id), ["p2"], "retry content must not leak into the first block")
        XCTAssertEqual(secondEnd?.id, "e2")
    }

    func testContinueGenerationUsesExplicitRuntimePolicy() {
        XCTAssertTrue(canContinueGeneration(for: agentState(
            generationPhase: "stopped",
            generationNotice: "Stopped by user",
            canResumeGeneration: true
        )))
        XCTAssertFalse(canContinueGeneration(for: agentState(
            generationPhase: "failed",
            generationNotice: "Model unloaded",
            canResumeGeneration: false
        )))
    }

    func testFailedSystemNoticeStaysVisibleWhenLiveChromeGone() {
        // Early 429 clears streamingText while phase stays failed — the durable
        // Error: notice must not hide as a "duplicate" of absent live chrome.
        let failedNoStream = agentState(
            generationPhase: "failed",
            generationNotice: "Provider request failed with 429",
            canResumeGeneration: true,
            streamingText: nil
        )
        XCTAssertFalse(showsLiveTerminalFailureChrome(for: failedNoStream))
        XCTAssertFalse(shouldHideSystemNoticeAsDuplicateTerminalStatus(kind: .error, state: failedNoStream))

        let failedWithStream = agentState(
            generationPhase: "failed",
            generationNotice: "Provider request failed with 429",
            canResumeGeneration: true,
            streamingText: "partial answer"
        )
        XCTAssertTrue(showsLiveTerminalFailureChrome(for: failedWithStream))
        XCTAssertTrue(shouldHideSystemNoticeAsDuplicateTerminalStatus(kind: .error, state: failedWithStream))

        let stoppedNoStream = agentState(
            generationPhase: "stopped",
            generationNotice: "Stopped by user",
            canResumeGeneration: true,
            streamingText: "   "
        )
        XCTAssertFalse(showsLiveTerminalFailureChrome(for: stoppedNoStream))
        XCTAssertFalse(shouldHideSystemNoticeAsDuplicateTerminalStatus(kind: .paused, state: stoppedNoStream))
    }

    func testContinueGenerationOffersNothingWithoutAnExplicitRuntimePolicy() {
        XCTAssertFalse(canContinueGeneration(for: agentState(
            generationPhase: "failed",
            generationNotice: "Provider request failed",
            canResumeGeneration: nil
        )))
    }

    func testProviderQuotaDumpNoticeUsesPlainLanguage() {
        let presentation = systemNoticePresentation(
            for: #"Error: Provider request failed with 402: {"error":{"message":"Insufficient custom token balance.","type":"insufficient_quota","param":null,"code":"insufficient_quota"}}"#,
            kind: .error
        )
        XCTAssertEqual(presentation.title, "Out of credits")
        XCTAssertEqual(
            presentation.detail,
            "The selected provider has no remaining token balance. Top up the account, then continue."
        )
        XCTAssertFalse(presentation.detail?.contains("{") ?? true)
        XCTAssertFalse(presentation.detail?.contains("insufficient_quota") ?? true)
    }

    func testProviderHumanizedNoticeKeepsRuntimeTitle() {
        let presentation = systemNoticePresentation(
            for: "Error: Out of credits: The selected provider has no remaining token balance. Top up the account, then continue.",
            kind: .error
        )
        XCTAssertEqual(presentation.title, "Out of credits")
        XCTAssertEqual(
            presentation.detail,
            "The selected provider has no remaining token balance. Top up the account, then continue."
        )
    }

    func testAFailureNoticeCarriesTheRemedyTheRuntimeNamed() throws {
        func notice(_ kind: String, _ args: String) throws -> StoreMessage {
            try JSONDecoder().decode(StoreMessage.self, from: Data("""
            {"id":"n","order":1,"role":"system","text":"Model not found: The model is gone.","createdAt":1,
             "noticeKind":"\(kind)","noticeArgs":\(args)}
            """.utf8))
        }
        XCTAssertEqual(try notice("run_failed", #"{"errorKind":"model_not_found","remedy":"pick_model"}"#).failureRemedy, .pickModel)
        XCTAssertEqual(try notice("run_failed", #"{"errorKind":"auth_missing","remedy":"open_providers"}"#).failureRemedy, .openProviders)
        XCTAssertNil(try notice("run_failed", #"{"errorKind":"rate_limited"}"#).failureRemedy, "a kind without a remedy has no button")
        XCTAssertNil(try notice("run_failed", #"{"errorKind":"x","remedy":"open_context_settings"}"#).failureRemedy, "never sent today, no UI")
        XCTAssertNil(try notice("run_failed", #"{"errorKind":"x","remedy":"from_a_newer_runtime"}"#).failureRemedy)
        XCTAssertNil(try notice("compaction_done", #"{"remedy":"open_providers"}"#).failureRemedy, "only failure notices offer one")
    }

    func testAContextTooSmallNoticeShowsTheRuntimeCopyWholeWithItsRemedy() throws {
        let text = "Model context too small: This model is loaded with a context of 4096 tokens; Mokun needs at least 16000 for a chat. "
            + "Reload it with a larger context (LM Studio: Context Length) or choose another model."
        let json = """
        {"id":"n","order":1,"role":"system","text":"\(text)","createdAt":1,"noticeKind":"run_failed",
         "noticeArgs":{"errorKind":"context_window_too_small","remedy":"pick_model","window":4096,"needed":16000}}
        """
        let message = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertEqual(message.failureRemedy, .pickModel)
        let presentation = systemNoticePresentation(for: message, kind: .error)
        XCTAssertEqual(presentation.title, "Model context too small")
        XCTAssertEqual(
            presentation.detail,
            "This model is loaded with a context of 4096 tokens; Mokun needs at least 16000 for a chat. "
                + "Reload it with a larger context (LM Studio: Context Length) or choose another model"
        )
    }

    func testARefusedSendCarriesItsRemedy() {
        let refused = MokunAPIService.SendMessageResult.parse([
            "success": false, "reason": "Add a model to get answers.", "code": "provider_unselected", "remedy": "open_providers"
        ])
        XCTAssertEqual(refused.remedy, .openProviders)
        XCTAssertNil(MokunAPIService.SendMessageResult.parse(["success": false, "reason": "busy"]).remedy)
    }

    func testNoticeKindDecidesToneWithoutReadingText() throws {
        let json = """
        {"id":"n1","order":1,"role":"system","text":"Error: Fournisseur hors crédits: Rechargez le compte.",
         "createdAt":1,"noticeKind":"run_failed",
         "noticeArgs":{"errorKind":"quota_exhausted","filesChanged":2,"shellRan":true}}
        """
        let failed = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))
        XCTAssertEqual(failed.noticeArgs?["errorKind"], .string("quota_exhausted"))
        XCTAssertEqual(failed.noticeArgs?["filesChanged"], .number(2))
        XCTAssertEqual(failed.noticeArgs?["shellRan"], .bool(true))

        XCTAssertEqual(systemMessageKind(for: failed), .error)
        let presentation = systemNoticePresentation(for: failed, kind: .error)
        XCTAssertEqual(presentation.title, "Fournisseur hors crédits")
        XCTAssertEqual(presentation.detail, "Rechargez le compte")
        XCTAssertEqual(presentation.icon, "exclamationmark.circle")

        // An info notice whose English text would have matched the legacy
        // error regex stays info once it carries a kind.
        var hook = message(id: "h1", order: 2, role: .system, text: "Project hook: stream upload failed")
        hook.noticeKind = "hook_message"
        XCTAssertEqual(systemMessageKind(for: hook), .info)

        // Unknown future kinds decode and render as info.
        var future = message(id: "f1", order: 3, role: .system, text: "Something new")
        future.noticeKind = "some_future_kind"
        XCTAssertEqual(systemMessageKind(for: future), .info)
    }

    func testHiddenNoticeTextIsReadOnlyForKindlessLegacyRows() {
        let legacy = message(id: "l1", order: 1, role: .system, text: "Generation stopped by user.")
        XCTAssertTrue(isHiddenSystemNotice(legacy))
        XCTAssertFalse(shouldDisplayMessage(legacy))

        var kinded = message(id: "k1", order: 2, role: .system, text: "Generation stopped by user.")
        kinded.noticeKind = "hook_message"
        XCTAssertFalse(isHiddenSystemNotice(kinded))
        XCTAssertTrue(shouldDisplayMessage(kinded))
    }

    func testFailureNoticeIconAndBracketedStartFailure() {
        var start = message(id: "s1", order: 1, role: .system, text: "[Error starting stream: socket closed]")
        start.noticeKind = "start_failed"
        let presentation = systemNoticePresentation(for: start, kind: systemMessageKind(for: start))
        XCTAssertEqual(presentation.title, "Error starting stream")
        XCTAssertEqual(presentation.detail, "socket closed")

        XCTAssertEqual(providerFailureIcon(errorKind: "model_unloaded"), "bolt.slash")
        XCTAssertEqual(providerFailureIcon(errorKind: "stream_stalled"), "wifi.exclamationmark")
        XCTAssertEqual(providerFailureIcon(errorKind: nil), "exclamationmark.circle")
    }

    func testLiveFailureNoticeReadsTheKindNotTheLanguage() {
        // German UI: the runtime sends the notice already in the UI language.
        let unloaded = failureNoticePresentation(
            text: "Modell entladen: Lade das Modell im Anbieter und fahre dann fort.",
            errorKind: "model_unloaded"
        )
        XCTAssertEqual(unloaded.title, "Modell entladen")
        XCTAssertEqual(unloaded.icon, "bolt.slash")

        let stalled = failureNoticePresentation(
            text: "Verbindung unterbrochen: Der Stream ist abgebrochen.",
            errorKind: "stream_stalled"
        )
        XCTAssertEqual(stalled.icon, "wifi.exclamationmark")

        // No kind (older runtime or an unclassified failure): the text as sent, default icon.
        let plain = failureNoticePresentation(text: "Etwas ist schiefgelaufen: Bitte erneut versuchen.", errorKind: nil)
        XCTAssertEqual(plain.title, "Etwas ist schiefgelaufen")
        XCTAssertEqual(plain.icon, "exclamationmark.circle")
    }

    func testFailureKindSuppliesClassCopyWhenTheNoticeDoesNotSplit() {
        let quota = failureNoticePresentation(text: "Kein Guthaben", errorKind: "quota_exhausted")
        XCTAssertEqual(quota.title, "Out of credits")
        let limited = failureNoticePresentation(text: "", errorKind: "rate_limited")
        XCTAssertEqual(limited.title, "Rate limited")
        let unknown = failureNoticePresentation(text: "Kein Guthaben", errorKind: "unknown")
        XCTAssertEqual(unknown.title, "Generation failed")
        XCTAssertEqual(unknown.detail, "Kein Guthaben")
    }

    func testFailedStatusCarriesTheRuntimeFailureKind() {
        let state = agentState(
            generationPhase: "failed",
            generationNotice: "Modell entladen: Lade das Modell im Anbieter.",
            generationFailureKind: "model_unloaded",
            canResumeGeneration: nil
        )
        XCTAssertEqual(
            resolveChatGenerationStatus(
                state: state, mode: .code, streamingText: nil, streamingReasoning: nil,
                activeTool: nil, promptProgress: nil
            ),
            .failed(message: "Modell entladen: Lade das Modell im Anbieter.", errorKind: "model_unloaded")
        )
    }

    func testARunThatWaitsForTheLocalModelSaysSo() {
        for (phase, expected) in [
            ("loading_model", ChatGenerationStatusKind.loadingModel()), ("waiting_for_model", .waitingForModel)
        ] {
            let state = agentState(
                generationPhase: phase, generationNotice: nil, generationFailureKind: nil, canResumeGeneration: nil
            )
            let status = resolveChatGenerationStatus(
                state: state, mode: .chat, streamingText: nil, streamingReasoning: nil,
                activeTool: nil, promptProgress: nil
            )
            XCTAssertEqual(status, expected)
            XCTAssertNotNil(status.modelWaitText)
        }
    }

    func testKindlessNoticeKeepsLegacyTextClassification() {
        let legacy = message(id: "l1", order: 1, role: .system, text: "Error: Rate limited: Wait a moment, then continue.")
        XCTAssertEqual(systemMessageKind(for: legacy), .error)
        XCTAssertEqual(systemNoticePresentation(for: legacy, kind: .error).title, "Rate limited")
    }

    func testPrepareLiveTurnStepsDensifiesToToolsAndStatus() {
        let steps: [TurnStepSnapshot] = [
            TurnStepSnapshot(id: "t1", kind: .thinking, phase: .completed, title: "Thinking", summary: "plan", subtitle: nil, icon: .tool, reasoning: "plan", toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: 1000),
            TurnStepSnapshot(id: "w1", kind: .tool, phase: .completed, title: "Listing", summary: ".", subtitle: nil, icon: .read, reasoning: nil, toolCallId: "c1", toolName: "workspace_ls", argsPreview: nil, startedAt: 3, completedAt: 4, thinkingDurationMs: nil),
            TurnStepSnapshot(id: "t2", kind: .thinking, phase: .running, title: "Thinking", summary: "next", subtitle: nil, icon: .tool, reasoning: "next", toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: 5, completedAt: nil, thinkingDurationMs: nil),
            TurnStepSnapshot(id: "w2", kind: .tool, phase: .running, title: "Creating file", summary: "a.css", subtitle: nil, icon: .write, reasoning: nil, toolCallId: "c2", toolName: "workspace_create", argsPreview: nil, startedAt: 6, completedAt: nil, thinkingDurationMs: nil)
        ]

        let whileWriting = steps
        // Keep in-flight thinking in the step list (stable segment ids). The
        // live thinking block owns the stream; running tools close it.
        XCTAssertEqual(whileWriting.map(\.kind), [.thinking, .tool, .thinking, .tool])
        XCTAssertEqual(whileWriting.first?.kind, .thinking)
        XCTAssertFalse(collapsedHistorySteps(in: whileWriting).contains { $0.id == "t2" })
        XCTAssertEqual(liveThinkingStep(in: whileWriting)?.id, "t2")
        XCTAssertEqual(liveRunningSteps(in: whileWriting).map(\.id), ["w2"])

        let whileThinking = steps.filter { $0.id != "w2" }
        XCTAssertEqual(whileThinking.map(\.kind), [.thinking, .tool, .thinking])
        XCTAssertEqual(whileThinking.last?.phase, .running)
        XCTAssertTrue(TurnThinkingDuration.hasRunning(whileThinking))
        XCTAssertTrue(liveRunningSteps(in: whileThinking).isEmpty)

        XCTAssertTrue(whileWriting.contains { $0.kind == .thinking })
    }

    @MainActor
    func testFinishedLiveThoughtKeepsItsStreamedBodyOnceTheAnswerStarts() {
        let memory = LiveThoughtMemory()
        let preview = TurnStepSnapshot(
            id: "think-live-memory", kind: .thinking, phase: .completed, title: "Thought", summary: "",
            subtitle: nil, icon: .tool, reasoning: "Compare the counts with the pack", toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 1_000, completedAt: 2_000
        )
        let full = "Compare the counts with the packets on hand, then flag the gaps for tomorrow."
        _ = overlayLiveStreamingReasoning([preview], streamingReasoning: full, memory: memory)
        // The answer streams: the reasoning stream is gone, the wire still holds the preview.
        let kept = overlayLiveStreamingReasoning([preview], streamingReasoning: nil, memory: memory)
        XCTAssertEqual(kept.first?.reasoning, full)
        // Another thought's step is not given that body.
        let other = preview.withReasoning("Read one page.")
        let untouched = overlayLiveStreamingReasoning([TurnStepSnapshot(
            id: "think-other", kind: .thinking, phase: .completed, title: "Thought", summary: "", subtitle: nil,
            icon: .tool, reasoning: other.reasoning, toolCallId: nil, toolName: nil, argsPreview: nil, startedAt: 1_000,
            completedAt: 2_000
        )], streamingReasoning: nil, memory: memory)
        XCTAssertEqual(untouched.first?.reasoning, "Read one page.")
    }

    @MainActor
    func testOverlayLiveStreamingReasoningReplacesRunningThoughtBody() {
        let steps: [TurnStepSnapshot] = [
            TurnStepSnapshot(
                id: "t1", kind: .thinking, phase: .completed, title: "Thought", summary: "old",
                subtitle: nil, icon: .tool, reasoning: "old preview", toolCallId: nil, toolName: nil,
                argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: 100
            ),
            TurnStepSnapshot(
                id: "t2", kind: .thinking, phase: .running, title: "Thinking", summary: "…rail",
                subtitle: nil, icon: .tool, reasoning: "…rail", toolCallId: nil, toolName: nil,
                argsPreview: nil, startedAt: 3, completedAt: nil, thinkingDurationMs: nil
            )
        ]
        let overlaid = overlayLiveStreamingReasoning(steps, streamingReasoning: "full cumulative body")
        XCTAssertEqual(overlaid[0].reasoning, "old preview")
        XCTAssertEqual(overlaid[1].reasoning, "full cumulative body")

        // Collapsed thought = stable head; streamed growth never moves it.
        let headPreview = thinkingPreviewText("HEAD" + String(repeating: "x", count: 20), limit: 8)
        XCTAssertTrue(headPreview.hasPrefix("HEAD"))
        XCTAssertTrue(headPreview.hasSuffix("…"))
        XCTAssertEqual(
            thinkingPreviewText("HEAD" + String(repeating: "x", count: 20) + " more streamed", limit: 8),
            headPreview
        )
    }

    @MainActor
    func testOverlayLiveStreamingReasoningHydratesCompletedLiveThought() {
        // LiveTurnTracker keeps thoughts completed after the first tool/content
        // flush. Expand still has to read streamingReasoning, not the rail tail.
        let railTail = "…ost via HostYourAI or STACKIT to keep costs predictable"
        let fullBody = """
        Host the model via HostYourAI or STACKIT to keep costs predictable \
        and data fully contained within the EU. Also compare managed GPU \
        options before locking a provider.
        """
        let completed = TurnStepSnapshot(
            id: "t1", kind: .thinking, phase: .completed, title: "Thought", summary: railTail,
            subtitle: nil, icon: .tool, reasoning: railTail, toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: 4000
        )
        let overlaid = overlayLiveStreamingReasoning([completed], streamingReasoning: fullBody)
        XCTAssertEqual(overlaid[0].reasoning, fullBody)

        let alreadyFull = overlayLiveStreamingReasoning(
            [completed.withReasoning(fullBody)],
            streamingReasoning: "short new stream"
        )
        XCTAssertEqual(alreadyFull[0].reasoning, fullBody)
    }

    func testPrepareLiveTurnStepsContinuesWithSearches() {
        // Same-title web searches become one chip that keeps each query.
        let twoSearches = RailBeatsDisplay.project([
            TurnStepSnapshot(id: "s1", kind: .tool, phase: .completed, title: "Searched web", summary: "a", subtitle: "cats", icon: .search, reasoning: nil, toolCallId: "1", toolName: "web_search", argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: nil),
            TurnStepSnapshot(id: "s2", kind: .tool, phase: .completed, title: "Searched web", summary: "b", subtitle: "dogs", icon: .search, reasoning: nil, toolCallId: "2", toolName: "web_search", argsPreview: nil, startedAt: 3, completedAt: 4, thinkingDurationMs: nil)
        ], live: false).beats.flatMap(\.chips)
        XCTAssertEqual(twoSearches.count, 1)
        XCTAssertEqual(twoSearches[0].members.map(\.id), ["s1", "s2"])
        XCTAssertEqual(twoSearches[0].chip.targetsDetail, "cats, dogs")
    }

    func testLiveThinkingAndMicrocopyStayStackedNotCompeting() {
        let thinking = TurnStepSnapshot(
            id: "t1", kind: .thinking, phase: .running, title: "Thinking", summary: "plan",
            subtitle: nil, icon: .tool, reasoning: "plan", toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 1, completedAt: nil, thinkingDurationMs: nil
        )
        let tool = TurnStepSnapshot(
            id: "w1", kind: .tool, phase: .running, title: "Writing", summary: "a.swift",
            subtitle: nil, icon: .write, reasoning: nil, toolCallId: "c1", toolName: "workspace_edit",
            argsPreview: nil, startedAt: 2, completedAt: nil, thinkingDurationMs: nil
        )

        // In-flight thought is a sibling stream, not a collapsed-history row.
        XCTAssertFalse(collapsedHistorySteps(in: [thinking]).contains { $0.id == "t1" })
        XCTAssertEqual(liveThinkingStep(in: [thinking])?.id, "t1")
        XCTAssertTrue(TurnThinkingDuration.hasRunning([thinking]))
        XCTAssertTrue(liveRunningSteps(in: [thinking]).isEmpty)

        // A running tool is a chip of its beat; the thought in flight stays the live thought.
        let mixed = [thinking, tool]
        XCTAssertEqual(liveRunningSteps(in: mixed).map(\.id), ["w1"])
        XCTAssertFalse(collapsedHistorySteps(in: mixed).contains { $0.id == "w1" })
        XCTAssertFalse(collapsedHistorySteps(in: mixed).contains { $0.id == "t1" })
        XCTAssertEqual(liveThinkingStep(in: mixed)?.id, "t1")
    }

    func testOnlyRunningThoughtOwnsLiveReasoning() {
        let completedThought = TurnStepSnapshot(
            id: "t1", kind: .thinking, phase: .completed, title: "Thought", summary: "…tail",
            subtitle: nil, icon: .tool, reasoning: "full cumulative reasoning", toolCallId: nil,
            toolName: nil, argsPreview: nil, startedAt: 1, completedAt: 2,
            thinkingDurationMs: 1_000
        )
        let resumedThought = TurnStepSnapshot(
            id: "t2", kind: .thinking, phase: .running, title: "Thinking", summary: "…new episode",
            subtitle: nil, icon: .tool, reasoning: "new live episode", toolCallId: nil,
            toolName: nil, argsPreview: nil, startedAt: 3, completedAt: nil
        )
        let runningTool = TurnStepSnapshot(
            id: "w1", kind: .tool, phase: .running, title: "Reading", summary: "file.swift",
            subtitle: nil, icon: .read, reasoning: nil, toolCallId: "c1", toolName: "workspace_read",
            argsPreview: nil, startedAt: 4, completedAt: nil
        )

        XCTAssertNil(liveThinkingStep(in: [completedThought]))
        XCTAssertEqual(liveThinkingStep(in: [completedThought, resumedThought])?.id, "t2")
        XCTAssertEqual(liveThinkingStep(in: [completedThought, resumedThought, runningTool])?.id, "t2")
        XCTAssertTrue(collapsedHistorySteps(in: [completedThought]).contains { $0.id == "t1" })
    }

    func testNextThinkingClosesPreviousThoughtInCollapsedHistory() {
        let first = TurnStepSnapshot(
            id: "t1", kind: .thinking, phase: .completed, title: "Thought", summary: "plan",
            subtitle: nil, icon: .tool, reasoning: "plan", toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: 1_200
        )
        let tool = TurnStepSnapshot(
            id: "w1", kind: .tool, phase: .completed, title: "Read", summary: "a.swift",
            subtitle: nil, icon: .read, reasoning: nil, toolCallId: "c1", toolName: "workspace_read",
            argsPreview: nil, startedAt: 3, completedAt: 4, thinkingDurationMs: nil
        )
        let next = TurnStepSnapshot(
            id: "t2", kind: .thinking, phase: .running, title: "Thinking", summary: "next",
            subtitle: nil, icon: .tool, reasoning: "next", toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 5, completedAt: nil, thinkingDurationMs: nil
        )
        let steps = [first, tool, next]
        XCTAssertEqual(liveThinkingStep(in: steps)?.id, "t2")
        XCTAssertTrue(collapsedHistorySteps(in: steps).contains { $0.id == "t1" })
        XCTAssertTrue(collapsedHistorySteps(in: steps).contains { $0.id == "w1" })
        XCTAssertFalse(collapsedHistorySteps(in: steps).contains { $0.id == "t2" })

        let finished = [
            first,
            tool,
            TurnStepSnapshot(
                id: "t2", kind: .thinking, phase: .completed, title: "Thought", summary: "next",
                subtitle: nil, icon: .tool, reasoning: "next", toolCallId: nil, toolName: nil,
                argsPreview: nil, startedAt: 5, completedAt: 6, thinkingDurationMs: 800
            )
        ]
        XCTAssertNil(liveThinkingStep(in: finished))
        XCTAssertEqual(collapsedHistorySteps(in: finished).map(\.id), ["t1", "w1", "t2"])
    }

    func testMergeHydratedTurnStepsDoesNotDropToolsWhenHeavyIsThinkingOnly() {
        let light = [
            TurnStepSnapshot(
                id: "t1", kind: .thinking, phase: .completed, title: "Thought", summary: "plan",
                subtitle: nil, icon: .tool, reasoning: "The user asked me to create a 20-page",
                toolCallId: nil, toolName: nil, argsPreview: nil,
                startedAt: 1, completedAt: 2
            ),
            TurnStepSnapshot(
                id: "s1", kind: .tool, phase: .completed, title: "Searched web", summary: "3 results",
                subtitle: "Ethel Cain", icon: .search, reasoning: nil, toolCallId: "c1",
                toolName: "web_search", argsPreview: nil, startedAt: 3, completedAt: 4
            ),
            TurnStepSnapshot(
                id: "s2", kind: .tool, phase: .completed, title: "Wikipedia", summary: "page",
                subtitle: "Preacher's Daughter", icon: .mcp, reasoning: nil, toolCallId: "c2",
                toolName: "mcp_wikipedia_get_page", argsPreview: nil,
                startedAt: 5, completedAt: 6
            )
        ]
        let heavy = [
            TurnStepSnapshot(
                id: "t1", kind: .thinking, phase: .completed, title: "Thought",
                summary: "plan", subtitle: nil, icon: .tool,
                reasoning: "The user asked me to create a 20-page academic paper. Let me check if the workspace already has files.",
                toolCallId: nil, toolName: nil, argsPreview: nil,
                startedAt: 1, completedAt: 2
            )
        ]
        let merged = mergeHydratedTurnSteps(light: light, heavy: heavy)
        XCTAssertEqual(merged.map(\.id), ["t1", "s1", "s2"])
        XCTAssertTrue((merged[0].reasoning ?? "").contains("workspace already has files"))
    }

    func testMergeHydratedTurnStepsKeepsLightWhenHeavyIdsAreUnrelatedAndThinner() {
        let light = [
            TurnStepSnapshot(
                id: "s1", kind: .tool, phase: .completed, title: "Searched web", summary: "3",
                subtitle: "q", icon: .search, reasoning: nil, toolCallId: "c1",
                toolName: "web_search", argsPreview: nil, startedAt: 1, completedAt: 2
            ),
            TurnStepSnapshot(
                id: "s2", kind: .tool, phase: .completed, title: "Searched web", summary: "2",
                subtitle: "q2", icon: .search, reasoning: nil, toolCallId: "c2",
                toolName: "web_search", argsPreview: nil, startedAt: 3, completedAt: 4
            )
        ]
        let heavy = [
            TurnStepSnapshot(
                id: "other", kind: .thinking, phase: .completed, title: "Thought", summary: "x",
                subtitle: nil, icon: .tool, reasoning: "full", toolCallId: nil, toolName: nil,
                argsPreview: nil, startedAt: 1, completedAt: 2
            )
        ]
        let merged = mergeHydratedTurnSteps(light: light, heavy: heavy)
        XCTAssertEqual(merged.map(\.id), ["s1", "s2"])
    }

    func testCompactingGenerationPhaseSurfacesInMicrocopy() {
        let state = AgentState(
            messages: [],
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: true,
            generationPhase: "compacting",
            generationNotice: nil,
            canResumeGeneration: nil,
            resumeUnavailableReason: nil,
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
            contextTokens: 0,
            maxContextTokens: 32768,
            activeTool: nil,
            activeToolCallId: nil,
            availableModels: ["model-a"],
            workspaceSummary: "",
            workspaceRoot: "/tmp/mokun",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
        XCTAssertEqual(effectiveGenerationPhase(for: state), .compacting)
        let status = resolveChatGenerationStatus(
            state: state,
            mode: .code,
            streamingText: nil,
            streamingReasoning: nil,
            activeTool: nil,
            promptProgress: nil
        )
        XCTAssertEqual(status, .compacting)
        XCTAssertEqual(liveWorkActivityPulseStatus(for: state, mode: .code), .compacting)
    }

    /// In-flight tools are rows below the streaming text (never under the tool
    /// group, which pinned "Creating…" above new LLM text); the pulse covers
    /// only what no row says.
    func testTurnChromeLiveStatusLeavesRunningToolsToTheirRows() {
        let creating = TurnStepSnapshot(
            id: "c1", kind: .tool, phase: .running, title: "Creating presentation",
            summary: "deck", subtitle: nil, icon: .document, reasoning: nil,
            toolCallId: "call1", toolName: "create_presentation", argsPreview: nil,
            startedAt: 1, completedAt: nil, thinkingDurationMs: nil
        )
        let thinking = TurnStepSnapshot(
            id: "t1", kind: .thinking, phase: .running, title: "Thinking", summary: "plan",
            subtitle: nil, icon: .tool, reasoning: "plan", toolCallId: nil, toolName: nil,
            argsPreview: nil, startedAt: 1, completedAt: nil, thinkingDurationMs: nil
        )

        // A running tool is its own row below the stream — the pulse never repeats it.
        for fallback in [ChatGenerationStatusKind.whimsicalIdle, .activeTool(name: "create_presentation", label: "Creating"), .composing(tokensPerSecond: nil)] {
            XCTAssertNil(resolveTurnChromeLiveStatus(isLive: true, steps: [creating], fallback: fallback))
        }
        var streaming = creating
        streaming.activity = "Writing · 18 KB"
        XCTAssertNil(resolveTurnChromeLiveStatus(isLive: true, steps: [streaming], fallback: .whimsicalIdle))

        // States the row cannot say stay on the pulse while the tool runs.
        XCTAssertEqual(
            resolveTurnChromeLiveStatus(isLive: true, steps: [creating], fallback: .awaitingPermission),
            .awaitingPermission
        )
        XCTAssertEqual(
            resolveTurnChromeLiveStatus(isLive: true, steps: [creating], fallback: .awaitingInput),
            .awaitingInput
        )

        // Thinking still owns the pulse inline — no twin trail status.
        XCTAssertNil(resolveTurnChromeLiveStatus(
            isLive: true,
            steps: [thinking],
            fallback: .whimsicalIdle
        ))

        // The group header names a finished call's wait, a thought's gap and the first token: no second row.
        let done = TurnStepSnapshot(
            id: "c2", kind: .tool, phase: .completed, title: "Created presentation",
            summary: "deck", subtitle: nil, icon: .document, reasoning: nil,
            toolCallId: "call2", toolName: "create_presentation", argsPreview: nil,
            startedAt: 1, completedAt: 2, thinkingDurationMs: nil
        )
        for fallback in [ChatGenerationStatusKind.whimsicalIdle, .composing(tokensPerSecond: nil)] {
            XCTAssertNil(resolveTurnChromeLiveStatus(isLive: true, steps: [done], fallback: fallback))
        }
        // What no header says stays, with or without a step.
        for fallback in [ChatGenerationStatusKind.compacting, .waitingProvider, .loadingModel(), .waitingForModel] {
            XCTAssertEqual(resolveTurnChromeLiveStatus(isLive: true, steps: [done], fallback: fallback), fallback)
        }

        // The one line before the first step.
        XCTAssertEqual(
            resolveTurnChromeLiveStatus(isLive: true, steps: [], fallback: .whimsicalIdle),
            .whimsicalIdle
        )
        XCTAssertNil(resolveTurnChromeLiveStatus(isLive: false, steps: [creating], fallback: .whimsicalIdle))
    }

    /// The regression this mechanism exists for: several thoughts split by tool
    /// calls must read as ONE growing total, never flip to a single step's time.
    func testThinkingTotalAccumulatesAcrossToolCallsAndStaysMonotone() {
        func thought(_ id: String, ms: Int?, running: Bool = false, startedAt: TimeInterval) -> TurnStepSnapshot {
            TurnStepSnapshot(
                id: id, kind: .thinking, phase: running ? .running : .completed,
                title: "Thinking", summary: "", subtitle: nil, icon: .tool, reasoning: "r",
                toolCallId: nil, toolName: nil, argsPreview: nil,
                startedAt: startedAt, completedAt: running ? nil : startedAt + Double(ms ?? 0),
                thinkingDurationMs: ms
            )
        }
        let read = TurnStepSnapshot(
            id: "r1", kind: .tool, phase: .completed, title: "Read", summary: "a.ts",
            subtitle: nil, icon: .read, reasoning: nil, toolCallId: "c1", toolName: "workspace_read",
            argsPreview: nil, startedAt: 1, completedAt: 2, thinkingDurationMs: nil
        )

        // 3s + 6s across two tool calls → 9s, not 6s.
        let finished = [thought("t1", ms: 3_000, startedAt: 0), read, thought("t2", ms: 6_000, startedAt: 10_000)]
        XCTAssertEqual(TurnThinkingDuration.totalMs(finished), 9_000)
        XCTAssertEqual(TurnThinkingDuration.label(for: finished), "Thought for 9s")

        // A third thought going live keeps building on 9s instead of restarting.
        let nowMs: TimeInterval = 100_000
        let live = finished + [thought("t3", ms: nil, running: true, startedAt: nowMs - 2_000)]
        let now = Date(timeIntervalSince1970: nowMs / 1000)
        XCTAssertEqual(TurnThinkingDuration.totalMs(live, now: now), 11_000)
        XCTAssertEqual(TurnThinkingDuration.label(for: live, now: now), "Thinking for 11s")

        // And it never dips below the completed total at any tick.
        for offset in [0.0, 0.4, 1.0, 5.0] {
            let tick = Date(timeIntervalSince1970: (nowMs - 2_000) / 1000 + offset)
            XCTAssertGreaterThanOrEqual(TurnThinkingDuration.totalMs(live, now: tick), 9_000)
        }
    }

    func testEditedRowShowsBasenameAndShellExpandShowsCommand() {
        let edit = TurnStepSnapshot(
            id: "e1", kind: .tool, phase: .completed, title: "Edited", summary: "ok",
            subtitle: "packages/swift-gui/Mokun/Views/Chat/TurnStepViews.swift",
            icon: .write, reasoning: nil, toolCallId: "c1", toolName: "workspace_edit",
            argsPreview: nil, targetPath: "packages/swift-gui/Mokun/Views/Chat/TurnStepViews.swift",
            startedAt: 1, completedAt: 2, thinkingDurationMs: nil,
            additions: 2, deletions: 11
        )
        XCTAssertEqual(turnToolFileDisplayName(step: edit, message: nil), "TurnStepViews.swift")

        let shell = TurnStepSnapshot(
            id: "s1", kind: .tool, phase: .completed, title: "Ran", summary: "exit 0",
            subtitle: nil, icon: .terminal, reasoning: nil, toolCallId: "c2", toolName: "shell_exec",
            argsPreview: nil, targetPath: nil, command: "python3 scripts/build_deck.py out.html 2>&1 | tail -20",
            startedAt: 3, completedAt: 4, thinkingDurationMs: nil
        )
        XCTAssertEqual(
            shellCommandFocusLine(step: shell, message: nil),
            "$ python3 scripts/build_deck.py out.html 2>&1 | tail -20"
        )
        XCTAssertNil(turnToolFileDisplayName(step: shell, message: nil))
    }

    func testDiffStatsPlaneSkipsDeferredTextWalk() {
        var presentation = MessagePresentation(
            kind: .tool,
            phase: .completed,
            title: "Edited",
            subtitle: "a.ts",
            summary: "ok",
            icon: .write,
            argsPreview: nil,
            targetPath: "a.ts",
            command: nil,
            query: nil,
            startedAt: nil,
            completedAt: nil,
            thinkingDurationMs: nil
        )
        presentation.additions = 4
        presentation.deletions = 2
        let withScalars = DiffStatsPlane.resolveRailStats(
            toolName: "workspace_edit",
            text: "ignored",
            textDeferred: true,
            presentation: presentation
        )
        XCTAssertEqual(withScalars.additions, 4)
        XCTAssertEqual(withScalars.deletions, 2)

        var bare = presentation
        bare.additions = nil
        bare.deletions = nil
        let deferred = DiffStatsPlane.resolveRailStats(
            toolName: "workspace_edit",
            text: """
            --- a/a.ts
            +++ b/a.ts
            @@ -1 +1 @@
            -old
            +new
            """,
            textDeferred: true,
            presentation: bare
        )
        XCTAssertNil(deferred.additions)
        XCTAssertNil(deferred.deletions)

        let legacy = DiffStatsPlane.resolveRailStats(
            toolName: "workspace_edit",
            text: """
            --- a/a.ts
            +++ b/a.ts
            @@ -1 +1 @@
            -old
            +new
            """,
            textDeferred: false,
            presentation: bare
        )
        XCTAssertEqual(legacy.additions, 1)
        XCTAssertEqual(legacy.deletions, 1)
    }

    func testDiffStatsIgnoreNonWriteTools() {
        // Playwright/error output often has bullet lines starting with `-`.
        let playwrightText = """
        Error: browser_navigate failed
        - page closed
        - timeout waiting for selector
        - net::ERR_CONNECTION_REFUSED
        - retry exhausted
        - see logs
        """
        XCTAssertNil(ToolDiffPreviewData.lineCounts(toolName: "browser_navigate", text: playwrightText))
        XCTAssertFalse(ToolDiffPreviewData.isDiffStatTool("browser_navigate"))
        XCTAssertTrue(ToolDiffPreviewData.isDiffStatTool("workspace_edit"))
        XCTAssertTrue(ToolDiffPreviewData.isDiffStatTool("workspace_edit_anchored"))
        XCTAssertTrue(ToolDiffPreviewData.isDiffStatTool("workspace_replace_symbol"))

        let unified = """
        --- a/src/a.ts
        +++ b/src/a.ts
        @@ -1,1 +1,1 @@
        -old
        +new
        """
        let fromStructured = ToolDiffPreviewData.parse(
            toolName: "workspace_edit",
            text: "✓ Edited src/a.ts (+1/-1)",
            structuredDiff: unified
        )
        XCTAssertNotNil(fromStructured)
        XCTAssertEqual(fromStructured?.path, "src/a.ts")
        XCTAssertEqual(fromStructured?.additions, 1)
        XCTAssertEqual(fromStructured?.deletions, 1)

        let browserStep = TurnStepSnapshot(
            id: "p1", kind: .tool, phase: .failed, title: "Playwright: Browser navigate",
            summary: "home", subtitle: nil, icon: .browser, reasoning: nil,
            toolCallId: "c1", toolName: "browser_navigate", argsPreview: nil,
            startedAt: 1, completedAt: 2, thinkingDurationMs: nil,
            additions: nil, deletions: 5
        )
        let writeStep = TurnStepSnapshot(
            id: "w1", kind: .tool, phase: .completed, title: "Edited file",
            summary: "a.css", subtitle: nil, icon: .write, reasoning: nil,
            toolCallId: "c2", toolName: "workspace_edit", argsPreview: nil,
            startedAt: 3, completedAt: 4, thinkingDurationMs: nil,
            additions: 3, deletions: 1, countsInDiff: true
        )
        XCTAssertFalse(stepShowsDiffStats(browserStep))
        XCTAssertTrue(stepShowsDiffStats(writeStep))
        let totals = aggregateDiffStats(from: [browserStep, writeStep])
        XCTAssertEqual(totals.additions, 3)
        XCTAssertEqual(totals.deletions, 1)
    }

    func testDiffRowsKeepStableIdentityAndUnifiedLinesAreMaterializedWithHunk() {
        let diff = """
        --- a/src/a.swift
        +++ b/src/a.swift
        @@ -1,2 +1,2 @@
         context
        -old value
        +new value
        """

        let first = ToolDiffPreviewData.parse(toolName: "workspace_edit", text: diff)
        let second = ToolDiffPreviewData.parse(toolName: "workspace_edit", text: diff)

        XCTAssertEqual(first?.hunks.first?.rows.map(\.id), second?.hunks.first?.rows.map(\.id))
        XCTAssertEqual(first?.hunks.first?.unifiedLines.map(\.id), second?.hunks.first?.unifiedLines.map(\.id))
        XCTAssertEqual(first?.hunks.first?.unifiedLines.map(\.marker), [" ", "−", "+"])
    }

    func testDiffPreviewIdentityChangesForSameLengthContentAndCountsEmbeddedJsonWithoutParsingRows() throws {
        let original = """
        --- a/src/a.swift
        +++ b/src/a.swift
        @@ -1,1 +1,1 @@
        -old
        +new
        """
        let changed = original.replacingOccurrences(of: "old", with: "odd")

        let originalPreview = ToolDiffPreviewData.parse(toolName: "workspace_edit", text: original)
        let changedPreview = ToolDiffPreviewData.parse(toolName: "workspace_edit", text: changed)
        XCTAssertEqual(original.count, changed.count)
        XCTAssertNotEqual(originalPreview?.id, changedPreview?.id)

        let encodedDiff = try XCTUnwrap(String(data: JSONEncoder().encode(original), encoding: .utf8))
        let payload = "{\"diff\":\(encodedDiff)}"
        let counts = ToolDiffPreviewData.lineCounts(toolName: "workspace_edit", text: payload)
        XCTAssertEqual(counts?.additions, 1)
        XCTAssertEqual(counts?.deletions, 1)
    }

    func testDiffRenderWindowProgressivelyExposesEveryCappedLine() {
        let hunks = (0..<3).map { hunkIndex in
            ToolDiffHunk(
                id: "h\(hunkIndex)",
                header: "@@ -1,30 +1,30 @@",
                rows: (0..<30).map { lineIndex in
                    ToolDiffRow(
                        before: ToolDiffLine(number: lineIndex, text: "before", kind: .removed),
                        after: nil
                    )
                }
            )
        }

        var visibleLimit = ToolDiffRenderWindow.initialLineCount
        var rowCounts = ToolDiffRenderWindow.rowCounts(for: hunks, limit: visibleLimit)
        XCTAssertEqual(rowCounts, [30, 10, 0])
        XCTAssertEqual(rowCounts.reduce(0, +), 40)

        visibleLimit += ToolDiffRenderWindow.pageSize
        rowCounts = ToolDiffRenderWindow.rowCounts(for: hunks, limit: visibleLimit)
        XCTAssertEqual(rowCounts, [30, 30, 20])

        visibleLimit += ToolDiffRenderWindow.pageSize
        rowCounts = ToolDiffRenderWindow.rowCounts(for: hunks, limit: visibleLimit)
        XCTAssertEqual(rowCounts, [30, 30, 30])
        XCTAssertEqual(rowCounts.reduce(0, +), hunks.reduce(0) { $0 + $1.rows.count })
    }

    func testReconstructTurnStepsRecoversLegacyToolsAndThinkingOnly() {
        let thinkingAssistant = message(
            id: "a1", order: 1, role: .assistant, text: "Done",
            reasoning: "I considered route A vs B."
        )
        let thinkingTurn = ConversationTurnPresentation(items: [
            .assistant(AssistantMessagePresentation(
                message: thinkingAssistant,
                precedingUserMessage: nil,
                citations: [],
                markdownText: "Done",
                copyText: "Done",
                footerTimestamp: ""
            ))
        ])
        let thinkingSteps = reconstructTurnSteps(from: thinkingTurn)
        XCTAssertEqual(thinkingSteps.count, 1)
        XCTAssertEqual(thinkingSteps[0].kind, .thinking)
        XCTAssertTrue(thinkingSteps[0].reasoning?.contains("route A") == true)

        let legacyTool = message(
            id: "t1", order: 2, role: .tool, text: "Read README.md",
            toolName: "workspace_read", toolCallId: "call_1"
        )
        let toolTurn = ConversationTurnPresentation(items: [
            .workActivity(WorkActivityPresentation(block: WorkActivityBlock(
                id: "work_t1",
                items: [.tools([legacyTool])]
            )))
        ])
        let toolSteps = reconstructTurnSteps(from: toolTurn)
        XCTAssertEqual(toolSteps.count, 1)
        XCTAssertEqual(toolSteps[0].kind, .tool)
        XCTAssertEqual(toolSteps[0].toolName, "workspace_read")
        XCTAssertFalse(toolSteps[0].title.isEmpty)
    }

    func testReconstructThinkingStepTreatsTimestampsAsMilliseconds() {
        // startedAt/completedAt are epoch milliseconds — the ×1000 fallback
        // inflated a 6 s thought into "Thought for 100m 0s".
        var assistant = message(
            id: "a1", order: 1, role: .assistant, text: "Done",
            reasoning: "I considered route A vs B."
        )
        let startMs = 1_700_000_000_000.0
        assistant = StoreMessage(
            id: assistant.id,
            order: assistant.order,
            role: assistant.role,
            text: assistant.text,
            reasoning: assistant.reasoning,
            createdAt: startMs,
            agentId: nil,
            toolName: nil,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil,
            presentation: MessagePresentation(
                kind: .thinking,
                phase: .completed,
                title: "Thought",
                subtitle: nil,
                summary: "plan",
                icon: .tool,
                argsPreview: nil,
                targetPath: nil,
                command: nil,
                query: nil,
                startedAt: startMs,
                completedAt: startMs + 6_000,
                thinkingDurationMs: nil
            ),
            turnPresentation: nil
        )
        let turn = ConversationTurnPresentation(items: [
            .assistant(AssistantMessagePresentation(
                message: assistant,
                precedingUserMessage: nil,
                citations: [],
                markdownText: "Done",
                copyText: "Done",
                footerTimestamp: ""
            ))
        ])
        let steps = reconstructTurnSteps(from: turn)
        XCTAssertEqual(steps.count, 1)
        XCTAssertEqual(steps[0].kind, .thinking)
        // 6 seconds of thinking — must be ~6000 ms, not 6_000_000 ms. The
        // runtime's thinking-duration plane reads the snapshot's stamps.
        XCTAssertEqual(
            TurnThinkingDuration.stepMs(steps[0]),
            6_000,
            "epoch-ms delta must not be multiplied by 1000"
        )
    }

    func testCompactionCheckpointRowDecodesAndStaysASystemRow() throws {
        let json = #"""
        {"id":"m2","order":2,"role":"system","text":"Context compacted","createdAt":1,
         "noticeKind":"context_compacted","noticeArgs":{"status":"completed"},
         "compaction":{"status":"completed","trigger":"auto","summary":"## Goal\n- ship",
                       "bridgeSource":"append-turn","boundaryOrder":1,"replacedMessages":40}}
        """#
        let compacted = try JSONDecoder().decode(StoreMessage.self, from: Data(json.utf8))

        let blocks = groupMessages([message(id: "u1", order: 0, role: .user, text: "Go"), compacted])

        guard case .system(let row) = blocks.last else { return XCTFail("Expected the checkpoint as a system row") }
        let checkpoint = try XCTUnwrap(row.compaction)
        XCTAssertEqual(checkpoint.boundaryOrder, 1)
        let display = compactionDividerDisplay(for: checkpoint)
        XCTAssertTrue(display.isExpandable)
        XCTAssertFalse(display.isRunning)
        XCTAssertEqual(display.summary, "## Goal\n- ship")
    }

    func testHydratedPresentationRebuildsTheAnswerFromTheWholeBody() {
        var cut = message(id: "a1", order: 1, role: .assistant, text: "Intro")
        cut.textDeferred = true
        var preview = AssistantMessagePresentation(
            message: cut,
            precedingUserMessage: nil,
            citations: [],
            markdownText: AssistantMessagePresentation.answerMarkdown(from: cut.text, citations: []),
            copyText: "Intro",
            footerTimestamp: "12:00"
        )
        preview.isLatestInSession = true
        XCTAssertEqual(preview.markdownText, "Intro")

        let whole = "Intro\n\n" + String(repeating: "Details. ", count: 50)
        let hydrated = preview.hydrated(fullText: "  \(whole)  ")

        XCTAssertEqual(
            hydrated.markdownText,
            AssistantMessagePresentation.answerMarkdown(from: whole, citations: [])
        )
        XCTAssertTrue(hydrated.markdownText.hasPrefix("Intro"))
        XCTAssertTrue(hydrated.markdownText.contains("Details."))
        XCTAssertGreaterThan(hydrated.markdownText.count, preview.markdownText.count)
        XCTAssertEqual(
            hydrated.copyText,
            ChatCitationFormatter.plainText(from: hydrated.markdownText, citations: [])
        )
        XCTAssertEqual(hydrated.id, preview.id)
        XCTAssertEqual(hydrated.footerTimestamp, "12:00")
        XCTAssertTrue(hydrated.isLatestInSession)
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        reasoning: String? = nil,
        toolName: String? = nil,
        toolCallId: String? = nil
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

    private func visualItemsContainWork(_ items: [ChatVisualTimelineItem]) -> Bool {
        for item in items {
            switch item {
            case .single(let block):
                if timelineBlockIsWork(block) { return true }
            case .conversationTurn(let turn):
                if turn.items.contains(where: timelineBlockIsWork) { return true }
            }
        }
        return false
    }

    private func timelineBlockIsWork(_ block: ChatTimelineItem) -> Bool {
        switch block {
        case .workActivity:
            return true
        default:
            return false
        }
    }

    private func agentState(
        generationPhase: String?,
        generationNotice: String?,
        generationFailureKind: String? = nil,
        canResumeGeneration: Bool?,
        streamingText: String? = nil
    ) -> AgentState {
        AgentState(
            messages: [],
            attachments: [],
            activeModel: "model-a",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: generationPhase,
            generationNotice: generationNotice,
            generationFailureKind: generationFailureKind,
            canResumeGeneration: canResumeGeneration,
            resumeUnavailableReason: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: "session-1",
            streamingText: streamingText,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32768,
            activeTool: nil,
            activeToolCallId: nil,
            availableModels: ["model-a"],
            workspaceSummary: "",
            workspaceRoot: "/tmp/mokun",
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }

    func testHumanToolArgFocusPrefersPathAndQuery() {
        XCTAssertEqual(
            humanToolArgFocus(#"{"path":"src/App.swift","start_line":1}"#),
            "src/App.swift"
        )
        XCTAssertEqual(
            humanToolArgFocus(#"{"query":"omnicourse migration","limit":10}"#),
            "omnicourse migration"
        )
        XCTAssertNil(humanToolArgFocus(#"{"foo":1,"bar":2}"#))
    }

}

final class ToolDiffParserTests: XCTestCase {
    func testHunkLinesStartingWithDashesAndPlusesAreContentNotHeaders() {
        let diff = """
        diff --git a/src/counter.c b/src/counter.c
        --- a/src/counter.c
        +++ b/src/counter.c
        @@ -1,4 +1,4 @@
         int n = 0;
        --- old comment
        +++ i;
        +-- new comment
         return n;
        """
        let preview = ToolDiffPreviewData.parse(toolName: "git_diff", text: diff)
        XCTAssertEqual(preview?.path, "src/counter.c")
        XCTAssertEqual(preview?.additions, 2)
        XCTAssertEqual(preview?.deletions, 1)
        let counts = ToolDiffPreviewData.lineCounts(toolName: "workspace_edit", text: diff)
        XCTAssertEqual(counts?.additions, 2)
        XCTAssertEqual(counts?.deletions, 1)
    }

    func testRemovedRunPairsWithAddedRunForSideBySide() {
        let diff = """
        --- a/a.txt
        +++ b/a.txt
        @@ -1,3 +1,3 @@
        -one
        -two
        +uno
        +dos
         three
        """
        let hunk = ToolDiffPreviewData.parse(toolName: "git_diff", text: diff)?.hunks.first
        XCTAssertEqual(hunk?.rows.count, 3)
        XCTAssertEqual(hunk?.rows.first?.before?.text, "one")
        XCTAssertEqual(hunk?.rows.first?.after?.text, "uno")
        XCTAssertEqual(hunk?.unifiedLines.map(\.line.text), ["one", "two", "uno", "dos", "three"])
    }

    func testActionFailureMessagePrefersTheRuntimeReason() {
        XCTAssertNil(ChatActionOutcome.failureMessage(raw: ["success": true], fallback: "x"))
        XCTAssertEqual(
            ChatActionOutcome.failureMessage(raw: ["success": false, "reason": "A run is active"], fallback: "x"),
            "A run is active"
        )
        XCTAssertEqual(ChatActionOutcome.failureMessage(raw: ["success": false], fallback: "x"), "x")
        XCTAssertEqual(ChatActionOutcome.failureMessage(raw: nil, fallback: "x"), "x")
    }

    func testReadingAnArtifactIsNotAWrite() {
        XCTAssertFalse(isArtifactWriteTool("read_artifact"))
        XCTAssertFalse(isArtifactWriteTool("list_artifacts"))
        XCTAssertTrue(isArtifactWriteTool("update_artifact"))
        XCTAssertTrue(isArtifactWriteTool("create_dashboard_artifact"))
    }
}
