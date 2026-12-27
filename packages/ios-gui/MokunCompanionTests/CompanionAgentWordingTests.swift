import XCTest
@testable import MokunCompanion

/// The runtime's words and verdicts on agent rows and runs: shown as received, with what an older Mac gets.
final class CompanionAgentWordingTests: XCTestCase {
    private func run(_ json: String) throws -> CompanionAgentInboxRun {
        try JSONDecoder().decode(CompanionAgentInboxRun.self, from: Data(json.utf8))
    }

    private func notices(_ runs: [CompanionAgentInboxRun]) -> [CompanionNotice] {
        CompanionNotificationPlanner.agentRunNotices(
            runs: runs, notified: [], since: 0, level: .all, appIsActive: false, displayedSessionId: nil)
    }

    func testARunShowsItsReasonAsReceived() throws {
        let failed = try run(#"""
        {"sessionId":"r","agent":"digest","title":"Daily digest","status":"blocked","problem":true,"endedAt":1000,
         "reasonCodes":["model_unreachable"],"reasonText":"Das Modell ist nicht erreichbar.","notifies":true}
        """#)
        XCTAssertEqual(failed.reasonText, "Das Modell ist nicht erreichbar.")
        XCTAssertEqual(failed.notifies, true)
        XCTAssertEqual(notices([failed]).first?.body, "Das Modell ist nicht erreichbar.")
    }

    func testCodesWithoutWordsReadGenerically() throws {
        let old = try run(#"{"sessionId":"r","status":"blocked","reasonCodes":["model_unreachable","folder_missing"]}"#)
        XCTAssertEqual(old.reasonText, CompanionAgentProblemText.unknown)
        XCTAssertNil(old.notifies)
        XCTAssertNil(try run(#"{"sessionId":"r2","status":"failed"}"#).reasonText)
    }

    func testARefusedStartSaysEachSentenceOnce() throws {
        let problems = try JSONDecoder().decode([CompanionAgentProblem].self, from: Data(#"""
        [{"code":"folder_missing","text":"A folder is missing."},{"code":"folder_unreadable","text":"A folder is missing."},
         {"code":"future_code"}]
        """#.utf8))
        XCTAssertEqual(CompanionAgentProblemText.sentences(problems), "A folder is missing.")
        XCTAssertEqual(
            CompanionAgentProblemText.sentences([CompanionAgentProblem(code: "needs_trust")]),
            CompanionAgentProblemText.unknown)
    }

    func testRosterRowsCarryTheRuntimeStatus() throws {
        let roster = #"{"result":{"success":true,"agents":[{"name":"a","status":"needs_fix","statusLabel":"Needs a fix"},{"name":"b"}]}}"#
        let agents = try XCTUnwrap(JSONDecoder().decode(
            CompanionAgentsReply<CompanionAgentListResult>.self, from: Data(roster.utf8)).result?.agents)
        let status = try XCTUnwrap(CompanionAgentRowStatus(try XCTUnwrap(agents.first)))
        XCTAssertEqual(status.label, "Needs a fix")
        XCTAssertEqual(status.tone, .attention)
        XCTAssertNil(CompanionAgentRowStatus(try XCTUnwrap(agents.last)))
    }

    func testNotifiesDecidesAndItsAbsenceKeepsThePhoneRule() {
        func ended(
            _ status: String, notifies: Bool?, mode: String? = nil, quiet: Bool = false
        ) -> CompanionAgentInboxRun {
            CompanionAgentInboxRun(
                sessionId: status, status: status, endedAt: 1000, notifies: notifies, quiet: quiet, notifyMode: mode)
        }
        XCTAssertEqual(notices([ended("blocked", notifies: false)]), [])
        XCTAssertEqual(notices([ended("failed", notifies: false)]), [])
        XCTAssertEqual(notices([ended("completed", notifies: false, mode: "always")]), [])
        XCTAssertEqual(notices([ended("blocked", notifies: true, mode: "never")]).count, 1)
        XCTAssertEqual(notices([ended("completed", notifies: true)]).count, 1)
        XCTAssertEqual(notices([ended("blocked", notifies: nil, mode: "never")]).count, 1)
        XCTAssertEqual(notices([ended("completed", notifies: nil, mode: "never")]), [])
        XCTAssertEqual(notices([ended("failed", notifies: nil, quiet: true)]), [])
    }
}
