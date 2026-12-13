import XCTest
@testable import Mokun

final class SubAgentSupportTests: XCTestCase {
    func testParseSubAgentContentExtractsNameAndTrimmedContent() {
        let parsed = parseSubAgentContent("▸ [Reviewer]:  found an edge case  ")

        XCTAssertEqual(parsed?.name, "Reviewer")
        XCTAssertEqual(parsed?.content, "found an edge case")
    }

    func testParseSubAgentContentRejectsMalformedInput() {
        XCTAssertNil(parseSubAgentContent("[Reviewer]: missing marker"))
        XCTAssertNil(parseSubAgentContent("▸ []: empty name"))
        XCTAssertNil(parseSubAgentContent("▸ [Reviewer] missing separator"))
    }

    func testParseSubAgentLifecycleNoticeStartedWithGoal() {
        let parsed = parseSubAgentLifecycleNotice(
            "▶ Sub-agent started: planner-1 — Rewrite index.html theme"
        )
        XCTAssertEqual(parsed?.kind, .started)
        XCTAssertEqual(parsed?.name, "planner-1")
        XCTAssertEqual(parsed?.goal, "Rewrite index.html theme")
    }

    func testParseSubAgentLifecycleNoticeStartedWithoutGoal() {
        let parsed = parseSubAgentLifecycleNotice("▶ Sub-agent started: coder-2")
        XCTAssertEqual(parsed?.kind, .started)
        XCTAssertEqual(parsed?.name, "coder-2")
        XCTAssertNil(parsed?.goal)
    }

    func testExtractSubAgentNameFromStartedNotice() {
        XCTAssertEqual(
            extractSubAgentName(from: "▶ Sub-agent started: planner-1 — do the thing"),
            "planner-1"
        )
    }

    func testParseSubAgentLifecycleNoticeCompletedAndFailed() {
        XCTAssertEqual(
            parseSubAgentLifecycleNotice("✓ Sub-agent completed: coder-1")?.kind,
            .completed
        )
        XCTAssertEqual(
            parseSubAgentLifecycleNotice("✗ Sub-agent failed: coder-1")?.kind,
            .failed
        )
        XCTAssertEqual(
            parseSubAgentLifecycleNotice("⚠ Sub-agent interrupted: Glyph")?.kind,
            .interrupted
        )
        XCTAssertEqual(
            parseSubAgentLifecycleNotice("⚠ Sub-agent interrupted: Glyph")?.name,
            "Glyph"
        )
    }

    func testSubAgentStatusLabel() {
        XCTAssertEqual(subAgentStatusLabel("running"), "Running")
        XCTAssertEqual(subAgentStatusLabel("completed"), "Completed")
        XCTAssertEqual(subAgentStatusLabel("error"), "Failed")
        XCTAssertEqual(subAgentStatusLabel("pending"), "Queued")
    }

    func testSubAgentTypePresentation() {
        XCTAssertEqual(subAgentTypeIconName("explore"), "magnifyingglass")
        XCTAssertEqual(subAgentTypeIconName("general"), "hammer")
        XCTAssertEqual(subAgentTypeIconName("future-kind"), "person.crop.circle")
        XCTAssertEqual(subAgentTypeLabel("explore"), "Explore")
        XCTAssertEqual(subAgentTypeLabel("general"), "General")
        XCTAssertNil(subAgentTypeLabel("  "))
    }

    func testSubAgentGoalPreviewTruncates() {
        let long = String(repeating: "a", count: 120)
        let preview = subAgentGoalPreview(long, limit: 40)
        XCTAssertTrue(preview.hasSuffix("…"))
        XCTAssertLessThanOrEqual(preview.count, 41)
    }

    func testParseSubAgentToolProgress() {
        let parsed = parseSubAgentToolProgress("workspace_create(style.css)")
        XCTAssertEqual(parsed?.toolName, "workspace_create")
        XCTAssertEqual(parsed?.detail, "style.css")

        XCTAssertEqual(parseSubAgentToolProgress("workspace_read")?.toolName, "workspace_read")
        XCTAssertNil(parseSubAgentToolProgress("plain prose"))
    }

    func testParseSubAgentRailStepHumanizes() {
        let step = parseSubAgentRailStep("▸ [Glyph]: workspace_create(artifacts/style.css)")
        XCTAssertTrue(step.label.lowercased().contains("style.css") || step.label.lowercased().contains("creat"))
        XCTAssertEqual(step.toolName, "workspace_create")
    }

    func testResolveSubAgentRunCollectsOwnStepsUntilEnd() {
        let messages = [
            notice("s1", 1, "▶ Sub-agent started: Glyph — Map the architecture"),
            notice("s2", 2, "▶ Sub-agent started: Quill — Inspect setup"),
            notice("p1", 3, "▸ [Glyph]: workspace_read(battle/battle.py)"),
            notice("p2", 4, "▸ [Quill]: workspace_ls(.)"),
            notice("e1", 5, "✓ Sub-agent completed: Glyph"),
            notice("r1", 6, "▶ Sub-agent started: Glyph — Follow-up"),
            notice("p3", 7, "▸ [Glyph]: workspace_glob(**/*.py)")
        ]

        let first = resolveSubAgentRun(startMessageId: "s1", in: messages)
        XCTAssertEqual(first?.name, "Glyph")
        XCTAssertEqual(first?.content.map(\.id), ["p1"])
        XCTAssertEqual(first?.endMessage?.id, "e1")
        XCTAssertEqual(SubAgentRunStatus(endMessage: first?.endMessage), .completed)

        let rerun = resolveSubAgentRun(startMessageId: "r1", in: messages)
        XCTAssertEqual(rerun?.content.map(\.id), ["p3"])
        XCTAssertNil(rerun?.endMessage)
        XCTAssertEqual(SubAgentRunStatus(endMessage: rerun?.endMessage), .running)

        XCTAssertNil(resolveSubAgentRun(startMessageId: "p1", in: messages))
        XCTAssertNil(resolveSubAgentRun(startMessageId: "missing", in: messages))
    }

    func testSubAgentRunStatusFromEndNotice() {
        XCTAssertEqual(SubAgentRunStatus(endMessage: notice("f", 1, "✗ Sub-agent failed: Glyph")), .failed)
        XCTAssertEqual(SubAgentRunStatus(endMessage: notice("i", 1, "⚠ Sub-agent interrupted: Glyph")), .interrupted)
    }

    // Legacy sessions only: a step stored as text has no runtime title, so the tool id is spelled out.
    func testSubAgentLiveActionLabelHumanizesToolCallsAndStubs() {
        XCTAssertEqual(subAgentLiveActionLabel("workspace_read(battle/game.py)"), "workspace read game.py")
        XCTAssertEqual(subAgentLiveActionLabel("workspace_read_symbol(battle/battle.py)"), "workspace read symbol battle.py")
        XCTAssertEqual(subAgentLiveActionLabel("workspace_ls…"), "workspace ls")
        XCTAssertEqual(subAgentLiveActionLabel("Investigating the route."), "Investigating the route.")
        XCTAssertNil(subAgentLiveActionLabel("   "))
        XCTAssertNil(subAgentLiveActionLabel(nil))
    }

    func testSubAgentElapsedLabel() {
        XCTAssertEqual(subAgentElapsedLabel(fromMs: 0, toMs: 42_000), "42s")
        XCTAssertEqual(subAgentElapsedLabel(fromMs: 0, toMs: 185_000), "3m 5s")
        XCTAssertEqual(subAgentElapsedLabel(fromMs: 0, toMs: 3_720_000), "1h 2m")
        XCTAssertEqual(subAgentElapsedLabel(fromMs: 10, toMs: 0), "0s")
        XCTAssertEqual(subAgentStepCountLabel(1), "1 step")
        XCTAssertEqual(subAgentStepCountLabel(9), "9 steps")
    }

    func testRunDisplayPrefersTheRuntimeRunRecord() throws {
        let json = """
        {"agentId":"Glyph","name":"Glyph","agentType":"explore","title":"Map the architecture",
         "brief":"Map the architecture and report the main loop.","status":"running","startedAt":1000,
         "activity":"Thinking about the loop",
         "steps":[
           {"id":"c1","toolName":"workspace_read","title":"Read game.py","icon":"read","phase":"completed","startedAt":2000,"completedAt":2500},
           {"id":"c2","toolName":"workspace_search","title":"Grepped","subtitle":"battle","icon":"search","phase":"failed","startedAt":3000,"completedAt":3100}
         ],
         "omittedSteps":3,"turns":4,"usage":{"promptTokens":9000,"completionTokens":400}}
        """
        let record = try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
        var start = notice("s1", 1, "▶ Sub-agent started: Glyph — Map the architecture")
        start.subAgentRun = record
        let display = subAgentRunDisplay(
            SubAgentRun(name: "Glyph", startMessage: start, content: [], endMessage: nil),
            roster: nil
        )
        XCTAssertEqual(display.status, .running)
        XCTAssertEqual(display.title, "Map the architecture")
        XCTAssertEqual(display.brief, "Map the architecture and report the main loop.")
        XCTAssertEqual(display.agentType, "explore")
        XCTAssertEqual(display.steps.map(\.title), ["Read game.py", "Grepped"])
        XCTAssertEqual(display.steps.last?.phase, .failed)
        XCTAssertEqual(display.stepCount, 5)
        XCTAssertEqual(display.activity, "Thinking about the loop")
        // Prose no step shows yet becomes the dialog's pending row.
        XCTAssertEqual(display.pendingActivity, "Thinking about the loop")
        XCTAssertEqual(subAgentUsageLabel(display.usage), "9.4k tokens")
    }

    func testRunDisplayFallsBackToLegacyNotices() {
        let start = notice("s1", 1, "▶ Sub-agent started: Quill — Inspect setup")
        let display = subAgentRunDisplay(
            SubAgentRun(
                name: "Quill",
                startMessage: start,
                content: [notice("p1", 2, "▸ [Quill]: workspace_read(battle/game.py)")],
                endMessage: notice("e1", 3, "✓ Sub-agent completed: Quill")
            ),
            roster: nil
        )
        XCTAssertEqual(display.status, .completed)
        XCTAssertEqual(display.steps.map(\.title), ["workspace read game.py"])
        XCTAssertNil(display.activity)
        XCTAssertNil(display.pendingActivity)
    }

    func testRunRecordMarksTheStartWhateverItsText() throws {
        // The start line's wording is runtime display text (it may change or be
        // localized) — the run record alone opens the block.
        var start = notice("s1", 1, "Unteragent gestartet: Glyph")
        start.subAgentRun = try runRecord(name: "Glyph", status: "completed")
        var rerun = notice("r1", 3, "Unteragent gestartet: Glyph")
        rerun.subAgentRun = try runRecord(name: "Glyph", status: "running")
        let messages = [start, notice("x1", 2, "Compacted 12 messages."), rerun]

        XCTAssertEqual(subAgentRunStartName(start), "Glyph")
        XCTAssertNil(subAgentRunStartName(notice("x", 1, "Compacted 12 messages.")))
        XCTAssertTrue(createsVisibleBlock(start))

        let blocks = groupMessages(messages)
        XCTAssertEqual(blocks.map(\.id), ["sa_s1", "sys_x1", "sa_r1"])
        let first = resolveSubAgentRun(startMessageId: "s1", in: messages)
        XCTAssertEqual(first?.name, "Glyph")
        XCTAssertNil(first?.endMessage)
        XCTAssertEqual(
            subAgentRunDisplay(try XCTUnwrap(first), roster: nil).status,
            .completed,
            "status comes from the record, not from an end line"
        )
    }

    func testRecordedRunsSharingANameDoNotClaimNameKeyedNotices() throws {
        var first = notice("s1", 1, "start")
        first.subAgentRun = try runRecord(name: "Glyph", status: "completed")
        var second = notice("s2", 4, "start")
        second.subAgentRun = try runRecord(name: "Glyph", status: "running")
        let progress = notice("p1", 2, "▸ [Glyph]: workspace_read(a.py)")
        let end = notice("e1", 3, "✓ Sub-agent completed: Glyph")
        let messages = [first, progress, end, second]

        let run = try XCTUnwrap(resolveSubAgentRun(startMessageId: "s2", in: messages))
        XCTAssertTrue(run.content.isEmpty)
        XCTAssertNil(run.endMessage)
        let firstRun = try XCTUnwrap(resolveSubAgentRun(startMessageId: "s1", in: messages))
        XCTAssertTrue(firstRun.content.isEmpty)
        XCTAssertNil(firstRun.endMessage)
        XCTAssertEqual(groupMessages(messages).map(\.id), ["sa_s1", "sys_p1", "sys_e1", "sa_s2"])
    }

    func testListingGroupsRunsAndReadsTheRunReport() throws {
        let json = """
        {"agentId":"a1","name":"Cortado","icon":"cortado","spawnToolCallId":"call_1","agentType":"general",
         "title":"Fix","brief":"Fix it.","status":"completed","startedAt":1000,"endedAt":2000,"steps":[],
         "report":"All fixed."}
        """
        var done = notice("s1", 1, "▶ Sub-agent started: Cortado")
        done.subAgentRun = try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
        var live = notice("s2", 2, "▶ Sub-agent started: Latte")
        live.subAgentRun = try runRecord(name: "Latte", status: "running")
        let messages = [done, live]
        let listing = subAgentListing(in: messages)
        XCTAssertEqual(listing.running.map(\.display.name), ["Latte"])
        XCTAssertEqual(listing.done.map(\.display.name), ["Cortado"])
        XCTAssertEqual(listing.done.first?.display.icon, "cortado")
        let run = try XCTUnwrap(listing.done.first?.run)
        XCTAssertEqual(subAgentReport(for: run), "All fixed.")
        XCTAssertNil(subAgentReport(for: try XCTUnwrap(listing.running.first?.run)))
    }

    private func runRecord(name: String, status: String) throws -> SubAgentRunPresentation {
        let json = """
        {"agentId":"\(name)","name":"\(name)","agentType":"explore","title":"Map","brief":"Map it.",
         "status":"\(status)","startedAt":1000,"steps":[]}
        """
        return try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
    }

    private func notice(_ id: String, _ order: Int, _ text: String) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: .system,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000_000 + Double(order) * 1000,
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
}
