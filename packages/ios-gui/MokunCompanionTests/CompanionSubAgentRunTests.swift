import MokunGUIKit
import XCTest
@testable import MokunCompanion

final class CompanionSubAgentRunTests: XCTestCase {
    private func decode(_ json: String) throws -> SubAgentRunPresentation {
        try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
    }

    func testFullRecordDecodes() throws {
        let run = try decode("""
        {"agentId":"a1","name":"Mocha","icon":"cortado","spawnToolCallId":"call-1","title":"Scan the docs",
         "agentType":"explore","brief":"Read every page.","status":"completed","startedAt":1000,"endedAt":13000,
         "report":"## Found\\nThree pages.","omittedSteps":2,"turns":4,
         "usage":{"promptTokens":900,"completionTokens":100,"costUsd":0.02},
         "steps":[{"id":"s1","toolName":"read_file","title":"Read a.md","subtitle":"docs","icon":"read",
                   "phase":"completed","startedAt":1100,"completedAt":1200}]}
        """)
        XCTAssertEqual(run.brief, "Read every page.")
        XCTAssertEqual(run.state, .completed)
        XCTAssertEqual(run.steps.map(\.title), ["Read a.md"])
        XCTAssertEqual(run.steps.first?.presentationIcon, .read)
        XCTAssertEqual(run.omittedSteps, 2)
        XCTAssertEqual(run.usage?.totalTokens, 1000)
        XCTAssertEqual(run.turns, 4)
    }

    func testMissingFieldsKeepTheIdentity() throws {
        let run = try decode(#"{"agentId":"a1","name":"Mocha"}"#)
        XCTAssertNil(run.status)
        XCTAssertTrue(run.steps.isEmpty)
        XCTAssertEqual(run.state, .unknown)
    }

    func testReshapedFieldsNeverBreakTheRun() throws {
        let run = try decode("""
        {"agentId":"a1","name":"Mocha","status":"running","startedAt":"soon","steps":[{"id":7},{"id":"s2","title":"Run tests","icon":"nope"}],
         "usage":"lots","turns":{"n":1},"report":5}
        """)
        XCTAssertEqual(run.state, .running)
        XCTAssertNil(run.startedAt)
        XCTAssertEqual(run.steps.map(\.id), ["s2"])
        XCTAssertEqual(run.steps.first?.presentationIcon, .tool)
        XCTAssertNil(run.usage)
        XCTAssertNil(run.turns)
        XCTAssertNil(run.report)
    }

    func testUnknownStatusIsNeitherRunningNorFailed() throws {
        let run = try decode(#"{"agentId":"a1","name":"Mocha","status":"paused"}"#)
        XCTAssertEqual(run.state, .unknown)
        XCTAssertFalse(run.isRunning)
        XCTAssertFalse(run.isFailed)
    }

    func testElapsedTicksWhileRunningAndFreezesAtTheEnd() {
        let running = SubAgentRunPresentation(agentId: "a", name: "A", status: "running", startedAt: 10_000)
        XCTAssertEqual(SubAgentRunFacts.elapsed(running, now: Date(timeIntervalSince1970: 25)), 15)
        XCTAssertNil(SubAgentRunFacts.durationText(running))
        XCTAssertNotNil(SubAgentRunFacts.runningSince(running))
        let done = SubAgentRunPresentation(
            agentId: "a", name: "A", status: "completed", startedAt: 10_000, endedAt: 52_000)
        XCTAssertEqual(SubAgentRunFacts.elapsed(done, now: Date(timeIntervalSince1970: 999)), 42)
        XCTAssertTrue(SubAgentRunFacts.durationText(done)?.contains("42") == true)
        XCTAssertNil(SubAgentRunFacts.runningSince(done))
    }

    func testNoTimesMeansNoDuration() {
        let done = SubAgentRunPresentation(agentId: "a", name: "A", status: "completed")
        XCTAssertNil(SubAgentRunFacts.elapsed(done))
        XCTAssertNil(SubAgentRunFacts.durationText(done))
    }

    func testResolveFindsTheNewestRecordOfAKeyedRun() {
        let first = SubAgentRunPresentation(agentId: "a", name: "A", spawnToolCallId: "c1", status: "running")
        let resumed = SubAgentRunPresentation(agentId: "a", name: "A", spawnToolCallId: "c2", status: "running")
        let settled = SubAgentRunPresentation(agentId: "a", name: "A", spawnToolCallId: "c1", status: "completed")
        let key = SubAgentRunKey(first)
        XCTAssertEqual(SubAgentRunFacts.resolve(key, in: [first, resumed, settled])?.status, "completed")
        XCTAssertNil(SubAgentRunFacts.resolve(key, in: [resumed]))
    }

    func testActivityIgnoresBlankText() {
        XCTAssertNil(SubAgentRunFacts.activity(SubAgentRunPresentation(agentId: "a", name: "A", activity: "  \n")))
        XCTAssertEqual(
            SubAgentRunFacts.activity(SubAgentRunPresentation(agentId: "a", name: "A", activity: " Reading x ")),
            "Reading x")
    }
}
