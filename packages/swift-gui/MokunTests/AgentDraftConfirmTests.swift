import XCTest
@testable import Mokun

final class AgentDraftConfirmTests: XCTestCase {
    private func result(name: String = "weekly-report", prompt: String = "Write the weekly report.") -> AgentDraftResult {
        AgentDraftResult(
            title: "Weekly report", name: name, prompt: prompt,
            triggers: [.schedule(AgentSchedule(every: .week, at: "09:00", days: [.fri]))],
            tools: ["workspace_read"], grants: ["WebSearch"], notifyMode: "when_result"
        )
    }

    func testTheCardCarriesTheRuntimesWordsAndTheFieldsToSave() {
        let confirm = AgentDraftConfirm.make(result(), triggerSummaries: ["Fridays at 09:00"], grantsSummary: "It may search the web.", takenNames: [])
        XCTAssertEqual(confirm.title, "Weekly report")
        XCTAssertEqual(confirm.handle, "weekly-report")
        XCTAssertEqual(confirm.when, ["Fridays at 09:00"])
        XCTAssertEqual(confirm.what, "Write the weekly report.")
        XCTAssertEqual(confirm.allowed, "It may search the web.")
        XCTAssertTrue(confirm.canCreate)
        XCTAssertEqual(confirm.draft.grants, ["WebSearch"])
        XCTAssertEqual(confirm.draft.tools, ["workspace_read"])
        XCTAssertEqual(confirm.draft.notifyMode, .whenResult, "a choice the draft made is kept")
        XCTAssertTrue(confirm.draft.isNew)
    }

    func testAMissingWordingFallsBackToTheKindAndNoTriggerReadsAsOnDemand() {
        let local = AgentDraftConfirm.make(result(), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(local.when, [local.draft.triggers[0].kindTitle])
        XCTAssertEqual(local.allowed, "")
        var none = result()
        none.triggers = []
        XCTAssertEqual(AgentDraftConfirm.make(none, triggerSummaries: [], grantsSummary: nil, takenNames: []).when, [AgentTriggerFormat.line(summaries: [], triggers: [])])
        let code = AgentDraftConfirm.make(result(), triggerSummaries: ["x"], grantsSummary: nil, takenNames: [], triggersEditable: false)
        XCTAssertTrue(code.draft.triggers.isEmpty, "a code workspace agent starts with @ only")
    }

    func testTheHandleIsMadeValidAndUniqueAndAnEmptyInstructionCannotBeCreated() {
        let taken = AgentDraftConfirm.make(result(), triggerSummaries: [], grantsSummary: nil, takenNames: ["weekly-report"])
        XCTAssertEqual(taken.handle, "weekly-report-2")
        let unnamed = AgentDraftConfirm.make(result(name: ""), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(unnamed.handle, "", "the editor asks the runtime for a handle")
        XCTAssertFalse(unnamed.draft.nameWasEdited)
        XCTAssertFalse(unnamed.canCreate)
        let empty = AgentDraftConfirm.make(result(prompt: "  "), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertFalse(empty.canCreate)
    }

    func testALongInstructionIsCutForTheCardOnly() {
        let long = String(repeating: "Check the inbox. ", count: 40)
        let confirm = AgentDraftConfirm.make(result(prompt: long), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertTrue(confirm.what.hasSuffix("…"))
        XCTAssertLessThanOrEqual(confirm.what.count, AgentDraftConfirm.excerptLimit + 1)
        XCTAssertEqual(confirm.draft.prompt, long.trimmingCharacters(in: .whitespacesAndNewlines))
    }

    func testDroppedPartsAreListedAsWarnings() {
        var r = result()
        r.warnings = [AgentDraftWarning(code: "tool_unknown", subject: "teleport"), AgentDraftWarning(code: "name_invalid")]
        let confirm = AgentDraftConfirm.make(r, triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(confirm.warnings.count, 2)
        XCTAssertTrue(confirm.warnings[0].contains("teleport"))
    }

    func testTheDraftsDefaultNotifyModeLeavesTheRuntimeDefaultInForce() {
        var plain = result()
        plain.notifyMode = "always"
        XCTAssertNil(AgentDraftConfirm.make(plain, triggerSummaries: [], grantsSummary: nil, takenNames: []).draft.notifyMode)
    }
}
