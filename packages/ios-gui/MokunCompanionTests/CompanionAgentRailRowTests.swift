import XCTest
@testable import MokunCompanion

final class CompanionAgentRailRowTests: XCTestCase {
    private func message(_ id: String, agent: String, spawn: String?) throws -> ChatMessage {
        let spawnField = spawn.map { #","spawnToolCallId":"\#($0)""# } ?? ""
        let json = """
        {"id":"\(id)","role":"system","text":"","reasoning":null,"createdAt":1,"order":1,
         "subAgentRun":{"agentId":"\(agent)","name":"Glyph"\(spawnField),"status":"running"}}
        """
        return try JSONDecoder().decode(ChatMessage.self, from: Data(json.utf8))
    }

    func testRunStartedByTheRowsToolCallWins() throws {
        let messages = [try message("m1", agent: "a1", spawn: "c1"), try message("m2", agent: "a1", spawn: "c2")]
        let run = resolveCompanionAgentRun(toolCallIds: ["c1", "c2"], agentId: "a1", in: messages)
        XCTAssertEqual(run?.spawnToolCallId, "c2")
    }

    func testFallsBackToTheAgentsLatestRunThenToNothing() throws {
        let messages = [try message("m1", agent: "a1", spawn: nil), try message("m2", agent: "a2", spawn: nil)]
        XCTAssertEqual(resolveCompanionAgentRun(toolCallIds: ["x"], agentId: "a1", in: messages)?.agentId, "a1")
        XCTAssertNil(resolveCompanionAgentRun(toolCallIds: ["x"], agentId: "a3", in: messages))
    }

    func testCupAssetFallsBackToEspresso() {
        XCTAssertEqual(companionAgentCupAsset("Latte"), "sub-agent-latte")
        XCTAssertEqual(companionAgentCupAsset(nil), "sub-agent-espresso")
        XCTAssertEqual(companionAgentCupAsset("  "), "sub-agent-espresso")
    }

    func testRunRecordIsNoTranscriptRow() throws {
        XCTAssertFalse(try message("m1", agent: "a1", spawn: "c1").isTranscriptRow)
    }
}
