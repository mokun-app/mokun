import XCTest
@testable import Mokun

@MainActor
final class AgentTriggerFormTests: XCTestCase {
    private func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

    func testTheTriggerFormNeedsACronTextAndAFutureOnceDate() {
        var form = AgentTriggerDraft(startingWith: .cron)
        let now = date("2026-11-06T10:00:00Z")
        XCTAssertNil(form.trigger(now: now))
        form.cron = " 0 9 * * 1-5 "
        XCTAssertEqual(form.trigger(now: now), .schedule(AgentSchedule(every: .cron, at: "", cron: "0 9 * * 1-5")))

        var once = AgentTriggerDraft(startingWith: .once)
        once.onceDate = now.addingTimeInterval(-60)
        XCTAssertNil(once.trigger(now: now), "a time that has passed cannot be scheduled")
        once.onceDate = now.addingTimeInterval(3600)
        guard case .schedule(let schedule) = once.trigger(now: now) else { return XCTFail("expected a schedule") }
        XCTAssertEqual(schedule.every, .once)
        XCTAssertEqual(AgentOnce.date(from: schedule.at).map { Int($0.timeIntervalSince1970) }, Int(once.onceDate.timeIntervalSince1970) / 60 * 60)
    }

    func testOnceAndCronTriggersRoundTripThroughTheWireAndTheirSummaries() throws {
        let json = """
        [{"kind":"schedule","every":"once","at":"2026-12-24T18:30"},{"kind":"schedule","every":"cron","cron":"0 9 1 * *"}]
        """
        let triggers = try JSONDecoder().decode([AgentTrigger].self, from: Data(json.utf8))
        XCTAssertEqual(triggers.count, 2)
        XCTAssertEqual(triggers[0].json["at"] as? String, "2026-12-24T18:30")
        XCTAssertNil(triggers[1].json["at"], "a cron trigger has no clock time")
        XCTAssertEqual(triggers[1].json["cron"] as? String, "0 9 1 * *")
        XCTAssertEqual(AgentTriggerDraft(triggers[1]).trigger(now: date("2026-11-06T10:00:00Z")), triggers[1])
    }

    func testTheRuntimesWordingWinsAndAKindFillsGaps() {
        let triggers: [AgentTrigger] = [
            .schedule(AgentSchedule(every: .day, at: "08:00")),
            .schedule(AgentSchedule(every: .cron, at: "", cron: "0 9 1 * *"))
        ]
        XCTAssertEqual(AgentTriggerFormat.line(summaries: ["Täglich um 08:00", ""], triggers: triggers), "Täglich um 08:00 · \(triggers[1].kindTitle)")
    }

    // MARK: Preview model

    @MainActor
    private final class PreviewAPI: AgentsAPI {
        var preview = AgentTriggerPreview(valid: true, summary: "Weekdays at 09:00", next: ["2026-11-09T09:00:00Z"])
        private(set) var asked = 0
        func listAgents() async throws -> [AgentSummary] { [] }
        func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
        func deleteAgent(scope: AgentScope, name: String) async throws {}
        func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "s" }
        func listAgentRuns(name: String) async throws -> [AgentRunInfo] { [] }
        func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] { [] }
        func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {}
        func setAgentsPaused(_ paused: Bool) async throws {}
        func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
        func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo { ModelServingSlotsInfo(locality: "remote", slots: nil) }
        func runDigest(sessionId: String) async throws -> AgentRunDigest { AgentRunDigest(tools: [], steps: [], excerpt: nil) }
        func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {}
        func endAgentRun(sessionId: String) async throws {}
        func previewTrigger(_ trigger: AgentTrigger, count: Int) async throws -> AgentTriggerPreview {
            asked += 1
            return preview
        }
    }

    func testTheSheetAsksTheRuntimeOnceAfterTheLastKeystrokeAndBlocksAnInvalidCron() async {
        let api = PreviewAPI()
        let model = AgentTriggerPreviewModel(api: api)
        let cron = AgentTrigger.schedule(AgentSchedule(every: .cron, at: "", cron: "0 9 * * 1-5"))
        model.update(cron)
        model.update(cron)
        model.update(cron)
        XCTAssertFalse(model.allowsAdding(customSchedule: true), "a custom schedule waits for the runtime's verdict")
        await waitUntil("valid preview") { if case .valid = model.state { return true } else { return false } }
        XCTAssertEqual(api.asked, 1, "typing is debounced")
        XCTAssertEqual(model.summary, "Weekdays at 09:00")
        XCTAssertTrue(model.allowsAdding(customSchedule: true))

        api.preview = AgentTriggerPreview(valid: false, error: "Five fields are needed.")
        model.update(.schedule(AgentSchedule(every: .cron, at: "", cron: "0 9 *")))
        await waitUntil("invalid preview") { model.state == .invalid("Five fields are needed.") }
        XCTAssertEqual(model.state, .invalid("Five fields are needed."))
        XCTAssertFalse(model.allowsAdding(customSchedule: true))
        model.update(nil)
        XCTAssertEqual(model.state, .none)
    }

    func testAPullRequestTriggerKeepsItsOccasionsAndIsIncompleteWithoutOne() throws {
        let sent = Data(#"{"kind":"pull_request","on":["check_failed","commented"],"mine":true}"#.utf8)
        let trigger = try JSONDecoder().decode(AgentTrigger.self, from: sent)
        var form = AgentTriggerDraft(trigger)
        XCTAssertEqual(form.trigger, trigger)
        XCTAssertEqual(trigger.json["on"] as? [String], ["check_failed", "commented"])
        XCTAssertTrue(trigger.needsMokunRunning)
        form.occasions = []
        XCTAssertNil(form.trigger)
        let newer = Data(#"{"kind":"pull_request","on":["review_requested"]}"#.utf8)
        XCTAssertFalse(try JSONDecoder().decode(AgentTrigger.self, from: newer).isEditable, "an occasion this client does not know is kept")
    }

    func testAPullRequestRunNamesItsPullRequestAndWhatHappened() {
        var origin = SessionRunOrigin(agent: "care", trigger: "pull_request", scheduledFor: nil)
        origin.pullRequest = SessionRunPullRequest(number: 12, title: "Add a legend", occasions: ["check_failed", "later_kind"])
        let bubble = AgentTriggerBubble.make(origin: origin, messageText: "", startedAt: Date(), agent: nil)
        XCTAssertEqual(bubble.text, "#12 Add a legend · \(AgentPullRequestOccasion.checkFailed.title)")
        let pending = AgentPending(kind: "pull_request", dueSince: "2026-11-09T08:00:00Z", pullRequest: 12, attempts: 0, nextAttemptAt: "")
        XCTAssertEqual(AgentPendingLine.make(pending)?.headline.hasPrefix("#12 · "), true)
    }
}
