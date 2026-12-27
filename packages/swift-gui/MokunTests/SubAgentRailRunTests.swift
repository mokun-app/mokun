import MokunGUIKit
import XCTest
@testable import Mokun

final class SubAgentRailRunTests: XCTestCase {
    func testRunStartedByTheRowsToolCallWins() throws {
        let older = try run(id: "r1", agent: "a1", spawn: "call-1")
        let resumed = try run(id: "r2", agent: "a1", spawn: "call-2")
        let other = try run(id: "r3", agent: "a2", spawn: "call-3")
        let found = resolveRailAgentRun(toolCallIds: ["call-1", "call-2"], agentId: "a1", in: [older, resumed, other])
        XCTAssertEqual(found?.id, "r2")
    }

    func testFallsBackToTheLatestRunOfTheAgent() throws {
        let first = try run(id: "r1", agent: "a1", spawn: nil)
        let second = try run(id: "r2", agent: "a1", spawn: nil)
        let other = try run(id: "r3", agent: "a2", spawn: nil)
        let found = resolveRailAgentRun(toolCallIds: ["call-9"], agentId: "a1", in: [first, second, other])
        XCTAssertEqual(found?.id, "r2")
    }

    func testNoRecordYetResolvesToNothing() throws {
        let other = try run(id: "r3", agent: "a2", spawn: "call-3")
        XCTAssertNil(resolveRailAgentRun(toolCallIds: ["call-1"], agentId: "a1", in: [other]))
        XCTAssertNil(resolveRailAgentRun(toolCallIds: [], agentId: nil, in: [other]))
    }

    func testAnchoredRunLeavesNoStandaloneBlock() throws {
        let anchored = try run(id: "r1", agent: "a1", spawn: "call-1")
        let unanchored = try run(id: "r2", agent: "a2", spawn: nil, order: 2)
        let blocks = groupMessages([anchored, unanchored])
        let started = blocks.compactMap { block -> String? in
            if case .subAgent(_, let start) = block { return start.id }
            return nil
        }
        XCTAssertEqual(started, ["r2"])
        XCTAssertTrue(subAgentRunIsRailAnchored(anchored))
        XCTAssertFalse(subAgentRunIsRailAnchored(unanchored))
    }

    func testBlankCallIdDoesNotAnchor() throws {
        XCTAssertFalse(subAgentRunIsRailAnchored(try run(id: "r1", agent: "a1", spawn: "  ")))
    }

    private func run(id: String, agent: String, spawn: String?, order: Int = 1) throws -> StoreMessage {
        let spawnField = spawn.map { #","spawnToolCallId":"\#($0)""# } ?? ""
        let json = """
        {"agentId":"\(agent)","name":"Glyph"\(spawnField),"agentType":"explore","title":"Map","brief":"Map it.",
         "status":"running","startedAt":1000,"steps":[]}
        """
        var message = StoreMessage(
            id: id,
            order: order,
            role: .system,
            text: "",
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
        message.subAgentRun = try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
        return message
    }
}
