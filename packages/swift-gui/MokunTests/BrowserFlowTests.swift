import MokunGUIKit
import XCTest
@testable import Mokun

/// "Save as flow" on the browser step card and the automation's flow picker: the save states, the wire
/// result, the picker's visibility by mode and the `workflow` key of an agent definition.
@MainActor
final class BrowserFlowTests: XCTestCase {
    private final class Recorder: BrowserFlowSaveClient {
        var answers: [BrowserFlowSaveResult]
        private(set) var calls: [(stepIds: [String], name: String, replace: Bool)] = []

        init(_ answers: [BrowserFlowSaveResult]) { self.answers = answers }

        func browserPaneSaveWorkflow(stepIds: [String], name: String, replace: Bool) async -> BrowserFlowSaveResult {
            calls.append((stepIds, name, replace))
            return answers.isEmpty ? BrowserFlowSaveResult(error: "none") : answers.removeFirst()
        }
    }

    private func card(phase: String, ids: [String] = ["a", "b"]) throws -> BrowserStepCard {
        let list = "[" + ids.map { "\"\($0)\"" }.joined(separator: ",") + "]"
        let json = #"{"stepIds":\#(list),"phase":"\#(phase)","count":2,"title":"t"}"#
        return try JSONDecoder().decode(BrowserStepCard.self, from: Data(json.utf8))
    }

    func testTheSaveFollowsACardThatGrewWhileRunning() async {
        let client = Recorder([BrowserFlowSaveResult(error: "none")])
        let early = BrowserFlowSaveModel(stepIds: ["a", "b"], client: client)
        let grown = BrowserStepCardBody.saveModel(early, stepIds: ["a", "b", "c"], client: client)
        await grown.save(name: "Login")
        XCTAssertEqual(client.calls.map(\.stepIds), [["a", "b", "c"]])

        grown.beginNaming()
        XCTAssertTrue(BrowserStepCardBody.saveModel(grown, stepIds: ["d"], client: client) === grown, "an open name prompt stays")
    }

    func testSavingAgainAfterTheCardGrewUnderThePromptSavesEveryStep() async {
        let saved = BrowserFlowSaveResult(success: true, name: "Login", steps: 2)
        let client = Recorder([saved, saved])
        let early = BrowserFlowSaveModel(stepIds: ["a", "b"], client: client)
        early.beginNaming()
        let held = BrowserStepCardBody.saveModel(early, stepIds: ["a", "b", "c"], client: client)
        await held.save(name: "Login")
        let again = BrowserStepCardBody.namingModel(held, stepIds: ["a", "b", "c"], client: client)
        XCTAssertTrue(again.isNaming)
        await again.save(name: "Login")
        XCTAssertEqual(client.calls.map(\.stepIds), [["a", "b"], ["a", "b", "c"]])
    }

    func testOnlyAFinishedCardOffersTheSave() throws {
        XCTAssertTrue(BrowserFlowSaveModel.canOffer(try card(phase: "completed")))
        XCTAssertTrue(BrowserFlowSaveModel.canOffer(try card(phase: "failed")))
        XCTAssertFalse(BrowserFlowSaveModel.canOffer(try card(phase: "running")))
        XCTAssertFalse(BrowserFlowSaveModel.canOffer(try card(phase: "completed", ids: [])))
    }

    func testASaveReportsTheNameAndStepCount() async {
        let client = Recorder([BrowserFlowSaveResult(success: true, name: "Login", steps: 3)])
        let model = BrowserFlowSaveModel(stepIds: ["a", "b"], client: client)
        model.beginNaming()
        await model.save(name: "  Login ")
        XCTAssertEqual(model.phase, .saved(name: "Login", steps: 3))
        XCTAssertEqual(client.calls.first?.stepIds, ["a", "b"])
        XCTAssertEqual(client.calls.first?.name, "Login")
        XCTAssertEqual(client.calls.first?.replace, false)
    }

    func testATakenNameAsksAndTheReplaceSavesWithTheFlag() async {
        let client = Recorder([
            BrowserFlowSaveResult(exists: true),
            BrowserFlowSaveResult(success: true, name: "Login", steps: 2)
        ])
        let model = BrowserFlowSaveModel(stepIds: ["a"], client: client)
        await model.save(name: "Login")
        XCTAssertEqual(model.phase, .askingReplace(name: "Login"))
        await model.confirmReplace()
        XCTAssertEqual(model.phase, .saved(name: "Login", steps: 2))
        XCTAssertEqual(client.calls.map(\.replace), [false, true])
    }

    func testDecliningTheReplaceLeavesNothingSaved() async {
        let client = Recorder([BrowserFlowSaveResult(exists: true)])
        let model = BrowserFlowSaveModel(stepIds: ["a"], client: client)
        await model.save(name: "Login")
        model.cancel()
        XCTAssertEqual(model.phase, .idle)
        XCTAssertEqual(client.calls.count, 1)
    }

    func testARefusalShowsTheRuntimesReason() async {
        let client = Recorder([BrowserFlowSaveResult(error: "The format has no step for upload.")])
        let model = BrowserFlowSaveModel(stepIds: ["a"], client: client)
        await model.save(name: "Login")
        XCTAssertEqual(model.phase, .failed("The format has no step for upload."))
    }

    func testTheWireResultParses() {
        let saved = BrowserFlowSaveResult.parse(["success": true, "workflow": "Login", "steps": 4])
        XCTAssertEqual(saved, BrowserFlowSaveResult(success: true, name: "Login", steps: 4))
        let taken = BrowserFlowSaveResult.parse(["success": false, "exists": true])
        XCTAssertTrue(taken.exists)
        XCTAssertFalse(taken.success)
        XCTAssertNotNil(BrowserFlowSaveResult.parse(nil).error)
    }

    func testThePickerIsOfferedInAgentModeOnly() {
        var draft = AgentDraft()
        XCTAssertTrue(draft.offersFlow)
        draft.usesScript = true
        XCTAssertFalse(draft.offersFlow)
    }

    func testTheDefinitionCarriesTheFlowAndClearsItWithNull() {
        var draft = AgentDraft()
        draft.name = "a"
        XCTAssertTrue(draft.definition()["workflow"] is NSNull)
        draft.workflow = "Login"
        XCTAssertEqual(draft.definition()["workflow"] as? String, "Login")
        draft.usesScript = true
        XCTAssertTrue(draft.definition()["workflow"] is NSNull)
    }

    func testAnAgentListingDecodesItsFlow() throws {
        let json = #"{"name":"nightly","workflow":"Login"}"#
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data(json.utf8))
        XCTAssertEqual(agent.workflow, "Login")
        XCTAssertEqual(AgentDraft(editing: agent).workflow, "Login")
        let bare = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"x"}"#.utf8))
        XCTAssertNil(bare.workflow)
    }
}
