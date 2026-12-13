import XCTest
@testable import Mokun

/// Pure logic of the Agents pages: handles, trigger lines, status and wire decoding.
final class AgentPresentationTests: XCTestCase {
    private var english: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.locale = Locale(identifier: "en_US")
        return calendar
    }

    // MARK: Handles

    func testNameProblems() {
        XCTAssertEqual(AgentNaming.problem(""), .empty)
        XCTAssertEqual(AgentNaming.problem("-start"), .invalid)
        XCTAssertEqual(AgentNaming.problem("has space"), .invalid)
        XCTAssertEqual(AgentNaming.problem(String(repeating: "a", count: 65)), .invalid)
        XCTAssertNil(AgentNaming.problem(String(repeating: "a", count: 64)))
        XCTAssertEqual(AgentNaming.problem("General"), .reserved)
        XCTAssertEqual(AgentNaming.problem("Daily", existing: ["daily"]), .taken)
        XCTAssertNil(AgentNaming.problem("Daily_2-b", existing: ["other"]))
    }

    // MARK: Trigger text

    func testFolderNameIsTheLastComponent() {
        XCTAssertEqual(AgentTriggerFormat.folderName("~/Documents/Inbox/"), "Inbox")
        XCTAssertEqual(AgentTriggerFormat.folderName("/Users/me/Scans"), "Scans")
        XCTAssertEqual(AgentTriggerFormat.folderName("~"), "~")
    }

    func testTriggerLineIsTheRuntimeWordingAndAKindWhereThereIsNone() {
        let schedule = AgentTrigger.schedule(AgentSchedule(every: .day, at: "07:00"))
        let folder = AgentTrigger.folder(AgentFolderTrigger(path: "~/In"))
        XCTAssertEqual(AgentTriggerFormat.line(summaries: ["Täglich um 07:00", "Neue Datei in In"], triggers: [schedule, folder]), "Täglich um 07:00 · Neue Datei in In")
        XCTAssertEqual(AgentTriggerFormat.line(summaries: ["Täglich um 07:00"], triggers: [schedule, folder]), "Täglich um 07:00 · \(folder.kindTitle)")
        XCTAssertEqual(AgentTriggerFormat.line(summaries: ["", ""], triggers: [schedule]), schedule.kindTitle, "no sentence is composed here")
        XCTAssertFalse(AgentTriggerFormat.line(summaries: [], triggers: []).isEmpty)
    }

    func testNextRunParsesISOWithAndWithoutFraction() {
        XCTAssertNotNil(AgentTriggerFormat.parseISO("2026-11-08T08:00:00.000Z"))
        XCTAssertNotNil(AgentTriggerFormat.parseISO("2026-11-08T08:00:00Z"))
        XCTAssertNil(AgentTriggerFormat.nextRunText("not a date"))
        XCTAssertNil(AgentTriggerFormat.nextRunText(nil))
        XCTAssertNotNil(AgentTriggerFormat.nextRunText("2026-11-08T08:00:00Z"))
    }

    // MARK: Status pill

    func testStatusPillFollowsWaitingThenLastRun() {
        var agent = AgentSummary(name: "a", title: "A")
        XCTAssertEqual(AgentStatusPill.make(for: agent), .idle)
        agent.lastRun = AgentLastRun(sessionId: "s", status: .failed, startedAt: 1)
        XCTAssertEqual(AgentStatusPill.make(for: agent), .failed)
        XCTAssertEqual(AgentStatusPill.failed.tone, .danger)
        agent.waiting = true
        XCTAssertEqual(AgentStatusPill.make(for: agent), .waiting)
        XCTAssertEqual(AgentStatusPill.waiting.tone, .attention)
        agent.waiting = false
        agent.lastRun = AgentLastRun(sessionId: "s", status: .completed, startedAt: 1)
        XCTAssertEqual(AgentStatusPill.make(for: agent).tone, .neutral)
    }

    // MARK: Trigger form

    func testTriggerFormRoundTripsEveryKind() {
        let triggers: [AgentTrigger] = [
            .schedule(AgentSchedule(every: .hour, at: "00:15", hours: 6)),
            .schedule(AgentSchedule(every: .day, at: "08:05")),
            .schedule(AgentSchedule(every: .weekday, at: "23:59")),
            .schedule(AgentSchedule(every: .week, at: "09:00", days: [.mon, .thu])),
            .folder(AgentFolderTrigger(path: "~/In", pattern: "*.pdf", recursive: true)),
            .folder(AgentFolderTrigger(path: "~/In", pattern: nil, recursive: nil))
        ]
        for trigger in triggers {
            XCTAssertEqual(AgentTriggerDraft(trigger).trigger, trigger)
        }
    }

    func testTriggerFormIsIncompleteWithoutFolderOrDays() {
        var form = AgentTriggerDraft()
        form.kind = .folder
        XCTAssertNil(form.trigger)
        form.folderPath = " ~/In "
        XCTAssertEqual(form.trigger, .folder(AgentFolderTrigger(path: "~/In", pattern: nil, recursive: nil)))
        form.kind = .schedule
        form.every = .week
        form.days = []
        XCTAssertNil(form.trigger)
        form.days = [.sun, .tue]
        XCTAssertEqual(form.trigger, .schedule(AgentSchedule(every: .week, at: "08:00", days: [.tue, .sun])))
    }

    // MARK: Wire

    func testSummaryKeepsTriggerKindsItCannotEditAsTheyWere() throws {
        let json = """
        {"name":"daily","title":"Daily","description":"d","prompt":"p","source":"project","readOnly":false,"path":"/x",
         "triggers":[{"kind":"schedule","every":"weekday","at":"08:00"},
                     {"kind":"webhook","url":"https://example.invalid"},
                     {"kind":"folder","path":"~/In","pattern":"*.pdf","recursive":true}],
         "grants":["Read"],"notify":{"done":true},"nextRunAt":"2026-11-08T08:00:00.000Z",
         "lastRun":{"sessionId":"s1","status":"waiting","startedAt":1760000000000},"waiting":true}
        """
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data(json.utf8))
        XCTAssertEqual(agent.triggers.count, 3)
        guard case .opaque(let kept) = agent.triggers[1] else { return XCTFail("the webhook must stay a trigger") }
        XCTAssertEqual(kept.object["url"] as? String, "https://example.invalid")
        XCTAssertFalse(agent.triggers[1].isEditable)
        XCTAssertEqual(agent.triggers[1].json["kind"] as? String, "webhook", "it is written back as the runtime sent it")
        XCTAssertEqual(agent.writeScope, .project)
        XCTAssertEqual(agent.notify?.done, true)
        XCTAssertEqual(agent.lastRun?.status, .waiting)
        XCTAssertTrue(agent.waiting)
    }

    func testImportedAgentHasNoWriteScope() throws {
        let json = #"{"name":"x","source":"claude-user","readOnly":true,"triggers":[],"grants":[],"waiting":false}"#
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data(json.utf8))
        XCTAssertNil(agent.writeScope)
        XCTAssertEqual(agent.title, "x")
    }

    func testTriggerJSONIsTheWriterShape() {
        let schedule = AgentTrigger.schedule(AgentSchedule(every: .week, at: "09:00", hours: 4, days: [.mon])).json
        XCTAssertEqual(schedule["kind"] as? String, "schedule")
        XCTAssertEqual(schedule["days"] as? [String], ["mon"])
        XCTAssertNil(schedule["hours"], "hours belongs to hourly schedules only")
        let folder = AgentTrigger.folder(AgentFolderTrigger(path: "~/In", pattern: "", recursive: false)).json
        XCTAssertEqual(folder["path"] as? String, "~/In")
        XCTAssertNil(folder["pattern"])
        XCTAssertNil(folder["recursive"])
    }

    // MARK: Grants

    func testToolNamesKeepFirstUseOrderWithoutDuplicates() {
        XCTAssertEqual(AgentGrantRules.toolNames(["read", nil, " read ", "write", "", "read"]), ["read", "write"])
        XCTAssertEqual(AgentGrantRules.adding(" tool(*) ", to: ["a"]), ["a", "tool(*)"])
        XCTAssertEqual(AgentGrantRules.adding("a", to: ["a"]), ["a"])
        XCTAssertEqual(AgentGrantRules.adding("  ", to: ["a"]), ["a"])
    }

    func testRunDigestListsStepsAndCutsTheResult() {
        let digest = AgentRunDigest.make(
            steps: [
                .init(toolName: "web_fetch", title: "Fetched page", failed: false),
                .init(toolName: "write", title: nil, failed: true),
                .init(toolName: nil, title: nil, failed: false),
                .init(toolName: "web_fetch", title: "Fetched page", failed: false)
            ],
            resultText: "  " + String(repeating: "x", count: 900)
        )
        XCTAssertEqual(digest.tools, ["web_fetch", "write"])
        XCTAssertEqual(digest.steps.map(\.title), ["Fetched page", "write", "Fetched page"])
        XCTAssertEqual(digest.steps.map(\.failed), [false, true, false])
        XCTAssertEqual(digest.excerpt?.count, AgentRunDigest.excerptLimit)
        XCTAssertNil(AgentRunDigest.make(steps: [], resultText: " \n").excerpt)
    }
}

/// Pure decisions of the run inbox, badge, notify choice, grants and "caught up".
final class AgentInboxTests: XCTestCase {
    private let locale = Locale(identifier: "en_US_POSIX")
    private let utc = TimeZone(identifier: "UTC")!

    private func decode(_ json: String) throws -> [AgentInboxRun] {
        try JSONDecoder().decode([AgentInboxRun].self, from: Data(json.utf8))
    }

    func testInboxRunDecodesTheWireShapeAndToleratesNewKinds() throws {
        let runs = try decode("""
        [{"sessionId":"s1","agent":"brief","title":"Morning briefing","projectId":"p1","trigger":"schedule",
          "startedAt":1700000000000,"status":"failed","unread":true,"problem":true,"reason":"Folder is missing"},
         {"sessionId":"s2","agent":"brief","title":"Morning briefing","projectId":"p1","trigger":"webhook",
          "startedAt":1700000100000,"status":"paused-by-future","quiet":true}]
        """)
        XCTAssertEqual(runs.count, 2, "an unknown kind or status must not drop the list")
        XCTAssertEqual(runs[0].reason, "Folder is missing")
        XCTAssertTrue(runs[0].unread && runs[0].problem)
        XCTAssertEqual(runs[1].trigger, .unknown)
        XCTAssertTrue(runs[1].quiet)
    }

    func testRowPresentationNamesStatusReasonAndUnread() {
        let failed = AgentInboxRun(sessionId: "a", agent: "x", title: "Backup", trigger: .folder, status: .failed, startedAt: 1_700_000_000_000, unread: true, problem: true, reason: "Disk full")
        let row = AgentInboxRow.make(failed, locale: locale, timeZone: utc)
        XCTAssertEqual(row.pill, .failed)
        XCTAssertEqual(row.reason, "Disk full")
        XCTAssertEqual(row.triggerSystemImage, "folder")
        XCTAssertTrue(row.unread)
        XCTAssertFalse(row.time.isEmpty)

        let quiet = AgentInboxRun(sessionId: "b", agent: "x", title: "Watch", status: .completed, startedAt: 1_700_000_000_000, quiet: true)
        XCTAssertEqual(AgentInboxRow.make(quiet, locale: locale, timeZone: utc).pill, .quiet)
        XCTAssertNil(AgentInboxRow.make(quiet, locale: locale, timeZone: utc).reason)

        let blocked = AgentInboxRun(sessionId: "c", agent: "x", title: "Sync", status: .skipped, startedAt: 1_700_000_000_000, problem: true, reason: "Model not reachable")
        XCTAssertEqual(AgentInboxRow.make(blocked, locale: locale, timeZone: utc).pill, .blocked)
        let chosen = AgentInboxRun(sessionId: "d", agent: "x", title: "Sync", status: .skipped, startedAt: 1_700_000_000_000)
        XCTAssertEqual(AgentInboxRow.make(chosen, locale: locale, timeZone: utc).pill, .skipped, "a skip the user chose is not a problem")
        XCTAssertEqual(AgentStatusPill.blocked.tone, .danger)
    }

    func testBadgeAddsWaitingAndUnreadAndPicksTheTone() {
        let waiting = AgentsStatus.Waiting(sessionId: "w", agent: "a", title: "A", projectId: "p")
        XCTAssertEqual(AgentsBadge.make(nil), AgentsBadge(count: 0, tone: .unread))
        XCTAssertEqual(AgentsBadge.make(AgentsStatus(waiting: [], unreadCount: 3, nextRuns: [], keepAlive: false)), AgentsBadge(count: 3, tone: .unread))
        XCTAssertEqual(
            AgentsBadge.make(AgentsStatus(waiting: [waiting], unreadCount: 2, nextRuns: [], keepAlive: false)),
            AgentsBadge(count: 3, tone: .waiting),
            "amber as long as any run waits for the user"
        )
    }

    func testNotifyModeMapsWireAndLegacyAndDefaults() {
        XCTAssertEqual(AgentNotifyMode(wire: "when_result"), .whenResult)
        XCTAssertEqual(AgentNotifyMode(wire: "bogus"), .always)
        XCTAssertEqual(AgentNotifyMode.whenResult.rawValue, "when_result")
        XCTAssertEqual(AgentNotifyMode.declared(AgentNotify(mode: "never", done: nil)), .never)
        XCTAssertEqual(AgentNotifyMode.declared(AgentNotify(mode: nil, done: true)), .always)
        XCTAssertEqual(AgentNotifyMode.declared(AgentNotify(mode: nil, done: false)), .never)
        XCTAssertNil(AgentNotifyMode.declared(nil), "an agent that wrote nothing keeps the runtime default")
    }

    func testDraftWritesNotifyModeOnlyWhenChosen() {
        var draft = AgentDraft()
        draft.name = "brief"
        draft.title = "Brief"
        draft.prompt = "Do it"
        XCTAssertNil(draft.definition()["notify"])
        draft.notifyMode = .whenResult
        XCTAssertEqual((draft.definition()["notify"] as? [String: String])?["mode"], "when_result")
        let legacy = AgentDraft(editing: AgentSummary(name: "old", title: "Old", notify: AgentNotify(mode: nil, done: false)))
        XCTAssertEqual(legacy.notifyMode, .never)
    }

    func testGrantLineShowsTheLabelAndKeepsTheRuleAsCaption() {
        let labels = AgentGrantText.labels([AgentGrantLabel(rule: "mcp__notion__create_page(*)", label: "Notion: create pages")])
        XCTAssertEqual(AgentGrantText.line(for: "mcp__notion__create_page(*)", labels: labels), .init(primary: "Notion: create pages", rule: "mcp__notion__create_page(*)"))
        XCTAssertEqual(AgentGrantText.line(for: "Read", labels: labels), .init(primary: "Read", rule: nil))
        XCTAssertEqual(AgentGrantText.line(for: "Read", labels: ["Read": "Read"]), .init(primary: "Read", rule: nil), "a label equal to the rule adds nothing")
        XCTAssertEqual(AgentRunHistoryRow.toolLabels(["mcp__notion__create_page(*)", "Grep"], labels: labels), ["Notion: create pages", "Grep"])
    }

    func testWaitingTextPrefersTheLabel() {
        let both = AgentsStatus.Waiting(sessionId: "s", agent: "a", title: "A", projectId: "p", toolName: "mcp__x__y", toolLabel: "Create a page")
        XCTAssertEqual(both.toolText, "Create a page")
        let rawOnly = AgentsStatus.Waiting(sessionId: "s", agent: "a", title: "A", projectId: "p", toolName: "Bash")
        XCTAssertEqual(rawOnly.toolText, "Bash")
    }

    func testCaughtUpNeedsAStartLateByMoreThanTwoMinutes() {
        let slot = AgentTriggerFormat.parseISO("2026-11-09T08:00:00Z")
        XCTAssertTrue(AgentCaughtUp.isCaughtUp(startedAt: AgentTriggerFormat.parseISO("2026-11-09T08:12:00Z"), scheduledFor: slot))
        XCTAssertFalse(AgentCaughtUp.isCaughtUp(startedAt: AgentTriggerFormat.parseISO("2026-11-09T08:01:00Z"), scheduledFor: slot))
        XCTAssertFalse(AgentCaughtUp.isCaughtUp(startedAt: nil, scheduledFor: slot), "without startedAt nothing is claimed")
    }

    func testCaughtUpNeedsAScheduleStartLateByMoreThanTwoMinutes() {
        func origin(_ trigger: String, started: String?) -> SessionRunOrigin {
            SessionRunOrigin(agent: "brief", trigger: trigger, scheduledFor: "2026-11-09T08:00:00Z", startedAt: started)
        }
        XCTAssertTrue(AgentCaughtUp.isCaughtUp(origin: origin("schedule", started: "2026-11-09T08:12:00Z")))
        XCTAssertFalse(AgentCaughtUp.isCaughtUp(origin: origin("schedule", started: "2026-11-09T08:01:00Z")))
        XCTAssertFalse(AgentCaughtUp.isCaughtUp(origin: origin("schedule", started: nil)), "without startedAt nothing is claimed")
        XCTAssertFalse(AgentCaughtUp.isCaughtUp(origin: origin("folder", started: "2026-11-09T09:00:00Z")))
        XCTAssertEqual(AgentRunRow.note(origin: origin("schedule", started: "2026-11-09T08:12:00Z"), status: .idle)?.text, "caught up")
        XCTAssertEqual(AgentRunRow.note(origin: origin("schedule", started: "2026-11-09T08:00:30Z"), status: .idle)?.text, "scheduled")
    }

    func testAgentRowShowsPausedWhenItOrTheAppIsPaused() {
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A", paused: true)), .paused)
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A"), globalPaused: true), .paused)
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A", paused: true, waiting: true)), .waiting, "a run that waits for the user still shows")
    }

    func testAFailedLastRunOutranksThePause() {
        let failed = AgentLastRun(sessionId: "s", status: .failed, startedAt: 1)
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A", paused: true, lastRun: failed)), .failed)
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A", lastRun: failed), globalPaused: true), .failed)
        let done = AgentLastRun(sessionId: "s", status: .completed, startedAt: 1)
        XCTAssertEqual(AgentStatusPill.make(for: AgentSummary(name: "a", title: "A", paused: true, lastRun: done)), .paused)
    }

}
