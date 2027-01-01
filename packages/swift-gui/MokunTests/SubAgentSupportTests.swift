import MokunGUIKit
import XCTest
@testable import Mokun

final class SubAgentSupportTests: XCTestCase {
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

    func testSubAgentLiveActionLabelTrimsAndPreviews() {
        XCTAssertEqual(subAgentLiveActionLabel("  Investigating the route. "), "Investigating the route.")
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

    func testAStartRowWithARunRecordRendersTheRun() throws {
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
            try XCTUnwrap(SubAgentRun(startMessage: start)),
            roster: nil
        )
        XCTAssertEqual(display.status, .running)
        XCTAssertEqual(display.title, "Map the architecture")
        XCTAssertEqual(display.brief, "Map the architecture and report the main loop.")
        XCTAssertEqual(display.typeLabel, "Explore")
        XCTAssertEqual(display.steps.map(\.title), ["Read game.py", "Grepped"])
        XCTAssertEqual(display.steps.last?.phase, .failed)
        XCTAssertEqual(display.stepCount, 5)
        XCTAssertEqual(display.activity, "Thinking about the loop")
        // Prose no step shows yet becomes the dialog's pending row.
        XCTAssertEqual(display.pendingActivity, "Thinking about the loop")
        XCTAssertEqual(subAgentUsageLabel(display.usage), "9.4k tokens")
        XCTAssertEqual(subAgentUsageLabel(SubAgentRunUsage(promptTokens: 2_830_000)), "2.8M tokens")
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
        XCTAssertEqual(
            subAgentRunDisplay(try XCTUnwrap(first), roster: nil).status,
            .completed,
            "status comes from the record"
        )
    }

    func testARunOfAnAgentFileShowsItsNameInPlaceOfTheBuiltInKind() throws {
        var record = try runRecord(name: "Latte", status: "running")
        record.definition = "menu-checker"
        var start = notice("s1", 1, "▶ Sub-agent started: Latte")
        start.subAgentRun = record
        let display = subAgentRunDisplay(try XCTUnwrap(SubAgentRun(startMessage: start)), roster: nil)
        XCTAssertEqual(display.typeLabel, "menu-checker")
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
