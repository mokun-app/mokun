import MokunGUIKit
import XCTest

/// The cards, rail step, message presentation and sub-agent run both native apps decode, with
/// invented shapes for a full record and for what a newer or older runtime may send.
final class TurnWireTypesTests: XCTestCase {
    private func decode<Value: Decodable>(_ type: Value.Type, _ json: String) throws -> Value {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }

    private let head = #""kind":"tool","phase":"completed","title":"Read plan.md","summary":"Read","icon":"read""#

    func testTheCardsOfAMessagePresentation() throws {
        let row = try decode(MessagePresentation.self, """
        {\(head),"chapter":{"title":"Beds"},
         "sideTask":{"title":"Water","summary":"Check the hose.","prompt":"Check it","status":"offered"},
         "followUps":{"suggestions":["And then?"]},
         "places":{"region":"North","places":[{"name":"Depot","searchQuery":"Depot North",
           "appleMapsUrl":"https://maps.apple.com/?q=a","googleMapsUrl":"https://maps.google.com/?q=a"}]},
         "writtenFiles":["artifacts/plan.md"],"actions":["opened"],"countsInDiff":true,"mcpServer":"Garden",
         "phrases":{"title":{"key":"step.read"}},"fileChanges":[],"outline":true}
        """)
        XCTAssertEqual(row.chapter, ChapterPresentation(title: "Beds"))
        XCTAssertEqual(row.sideTask?.status, "offered")
        XCTAssertEqual(row.followUps?.suggestions, ["And then?"])
        XCTAssertEqual(row.places?.places.map(\.name), ["Depot"])
        XCTAssertEqual(row.writtenFiles, ["artifacts/plan.md"])
        XCTAssertEqual(row.actions, ["opened"])
        XCTAssertEqual(row.countsInDiff, true)
        XCTAssertEqual(row.mcpServer, "Garden")
        XCTAssertEqual(row.phrases?.title?.key, "step.read")
        let again = try JSONDecoder().decode(MessagePresentation.self, from: JSONEncoder().encode(row))
        XCTAssertEqual(again, row)
    }

    func testAReshapedCardLeavesTheRestOfTheMessage() throws {
        let row = try decode(MessagePresentation.self, """
        {\(head),"chapter":7,"sideTask":{"title":"x"},"places":{"places":"none"},"writtenFiles":{},"actions":3}
        """)
        XCTAssertEqual(row.title, "Read plan.md")
        XCTAssertNil(row.chapter)
        XCTAssertNil(row.sideTask)
        XCTAssertNil(row.places)
        XCTAssertNil(row.writtenFiles)
        XCTAssertNil(row.actions)
        XCTAssertThrowsError(try decode(MessagePresentation.self, #"{"kind":"tool","phase":"running"}"#))
    }

    func testARunningStepWithItsLiveFields() throws {
        let step = try decode(TurnStepSnapshot.self, """
        {"id":"s1",\(head),"resolvedPath":"/work/plan.md","resolvedAccess":"write","liveOutput":"line",
         "designDraft":{"ref":"artifacts/a/a.html","revision":2,"visible":false},"mcpServer":"Garden",
         "browser":{"url":"http://localhost:5173/","foldedInto":"s0"},"todo":{"id":"t","content":"x"}}
        """)
        XCTAssertEqual(step.resolvedPath, "/work/plan.md")
        XCTAssertEqual(step.resolvedAccess, "write")
        XCTAssertEqual(step.liveOutput, "line")
        XCTAssertEqual(step.designDraft, DesignDraftStep(ref: "artifacts/a/a.html", revision: 2, visible: false))
        XCTAssertEqual(step.mcpServer, "Garden")
        XCTAssertEqual(step.browser?.foldedInto, "s0")
        let reshaped = try decode(TurnStepSnapshot.self, """
        {"id":"s2",\(head),"designDraft":1,"browser":"x","liveOutput":[],"actions":"a"}
        """)
        XCTAssertNil(reshaped.designDraft)
        XCTAssertNil(reshaped.browser)
        XCTAssertNil(reshaped.liveOutput)
        XCTAssertNil(reshaped.actions)
    }

    func testABrowserCardAndItsGaps() throws {
        let facts = try decode(BrowserStepFacts.self, """
        {"url":7,"tabId":"t1","label":{"key":"browser.click"},
         "card":{"count":2,"phase":"queued","steps":[{"stepId":"a","label":"opens","phase":"running"}],"show":{}}}
        """)
        XCTAssertNil(facts.url)
        XCTAssertEqual(facts.card?.phase, .completed)
        XCTAssertEqual(facts.card?.steps.first?.phase, .running)
        XCTAssertEqual(facts.card?.title, "")
        XCTAssertNil(facts.card?.show)
        XCTAssertNil(try decode(BrowserStepFacts.self, #"{"card":{"count":"many"}}"#).card)
    }

    func testADraftWithoutAUsableRefIsUnusable() throws {
        XCTAssertFalse(try decode(DesignDraftStep.self, #"{"revision":1}"#).isUsable)
    }

    func testASubAgentRunRecord() throws {
        let run = try decode(SubAgentRunPresentation.self, """
        {"agentId":"a1","name":"Mocha","agentType":"explore","title":"Scan","brief":"Read.","status":"completed",
         "resumed":true,"startedAt":1000,"endedAt":13000,"turns":4,"omittedSteps":2,
         "usage":{"promptTokens":900,"completionTokens":100,"costUsd":0.02},
         "steps":[{"id":"s1","toolName":"read_file","title":"Read a.md","icon":"read","phase":"completed",
                   "startedAt":1100,"designDraft":{"ref":"a.html","revision":1}}]}
        """)
        XCTAssertEqual(run.agentType, "explore")
        XCTAssertEqual(run.resumed, true)
        XCTAssertEqual(run.steps.first?.icon, .read)
        XCTAssertEqual(run.steps.first?.designDraft?.ref, "a.html")
        XCTAssertEqual(run.usage?.completionTokens, 100)
        XCTAssertEqual(try JSONDecoder().decode(SubAgentRunPresentation.self, from: JSONEncoder().encode(run)), run)
    }

    func testABadRunStepDropsItselfAndTheRunSurvives() throws {
        let run = try decode(SubAgentRunPresentation.self, """
        {"agentId":"a1","name":"Mocha","startedAt":"soon","usage":"lots",
         "steps":[{"id":7},{"id":"s2","title":"Run tests","icon":"nope"}]}
        """)
        XCTAssertEqual(run.steps.map(\.id), ["s2"])
        XCTAssertEqual(run.steps.first?.icon, .tool)
        XCTAssertNil(run.startedAt)
        XCTAssertNil(run.usage)
        XCTAssertNil(run.status)
        XCTAssertThrowsError(try decode(SubAgentRunPresentation.self, #"{"name":"Mocha"}"#))
    }
}
