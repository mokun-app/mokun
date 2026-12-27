import XCTest
@testable import Mokun

@MainActor
private final class StubLoginItems: LoginItemService {
    var status: LoginItemStatus = .off
    var registerResult: LoginItemStatus = .enabled
    var failure: Error?
    private(set) var openedSettings = false

    func register() throws {
        if let failure { throw failure }
        status = registerResult
    }
    func unregister() throws { status = .off }
    func openSystemSettings() { openedSettings = true }
}

@MainActor
final class AgentBackgroundTests: XCTestCase {
    private func status(waiting: [AgentsStatus.Waiting] = [], next: [AgentsStatus.NextRun] = [], keepAlive: Bool = false, paused: Bool = false) -> AgentsStatus {
        AgentsStatus(waiting: waiting, paused: paused, nextRuns: next, keepAlive: keepAlive)
    }

    private func waitingItem(_ session: String = "run-1", rule: String? = "Bash(git status)") -> AgentsStatus.Waiting {
        AgentsStatus.Waiting(sessionId: session, agent: "daily", title: "Daily", projectId: "p1", toolName: "Bash", reason: nil, rememberRule: rule)
    }

    // MARK: Keep alive

    func testKeepAliveFollowsTheChatRuntimeOnly() {
        let chat = status(keepAlive: true)
        XCTAssertEqual(AgentKeepAlive.mirrored(incoming: chat, activeMode: .chat, probed: nil), chat)
        XCTAssertEqual(
            AgentKeepAlive.mirrored(incoming: status(keepAlive: false), activeMode: .code, probed: chat),
            chat,
            "a code runtime never replaces the chat runtime's status"
        )
        XCTAssertNil(AgentKeepAlive.mirrored(incoming: nil, activeMode: .chat, probed: chat))
    }

    func testTheAppStaysAliveOnlyWhileAnAgentHasATrigger() {
        XCTAssertFalse(AgentKeepAlive.keepsRunning(nil))
        XCTAssertFalse(AgentKeepAlive.keepsRunning(status(keepAlive: false)))
        XCTAssertTrue(AgentKeepAlive.keepsRunning(status(keepAlive: true)))
    }

    func testMenuBarShowsWhileKeptAliveOrWaiting() {
        XCTAssertFalse(AgentKeepAlive.showsMenuBar(status()))
        XCTAssertTrue(AgentKeepAlive.showsMenuBar(status(keepAlive: true)))
        XCTAssertTrue(AgentKeepAlive.showsMenuBar(status(waiting: [waitingItem()])))
        XCTAssertTrue(AgentKeepAlive.showsMenuBar(status(paused: true)), "the global pause keeps the item so Resume is reachable")
        XCTAssertFalse(AgentKeepAlive.needsAttention(status(keepAlive: true)))
        XCTAssertTrue(AgentKeepAlive.needsAttention(status(waiting: [waitingItem()])))
    }

    func testRuntimeManagerNeverEvictsTheChatRuntimeWhileKeptAlive() {
        let entries: [(key: String, mode: MokunSurfaceMode, lastUsed: Date)] = [
            ("chat", .chat, Date(timeIntervalSince1970: 1)),
            ("code", .code, Date(timeIntervalSince1970: 2))
        ]
        let victims = RuntimeManager.evictionVictims(entries: entries, activeKey: "code", keeping: 1, mayEvictChat: true)
        XCTAssertEqual(victims, ["chat"], "without agents the idle chat runtime may go")
        let kept = RuntimeManager.evictionVictims(entries: entries, activeKey: "code", keeping: 1, mayEvictChat: false)
        XCTAssertEqual(kept, [])
        let manager = RuntimeManager()
        XCTAssertFalse(manager.agentsKeepAlive, "off until an agent has a schedule or folder trigger")
    }

    // MARK: Run-end notifications

    private func finishedRun(_ id: String, outcome: String? = "completed", error: String? = nil) -> (MokunUserNotification.Snapshot, MokunUserNotification.Snapshot) {
        var before = MokunUserNotification.Snapshot(sessionId: "other")
        before.runs = [id: .init(generating: true, phase: "running")]
        var after = MokunUserNotification.Snapshot(sessionId: "other")
        after.runs = [id: .init(generating: false, phase: outcome == "failed" ? "failed" : "idle", outcome: outcome, error: error)]
        return (before, after)
    }

    private let scheduleOrigin = SessionRunOrigin(agent: "daily", trigger: "schedule", scheduledFor: nil)

    func testAnAgentRunsEndIsNotDerivedFromTheActiveRuntimesSessionActivity() {
        for outcome in ["completed", "failed"] {
            let (before, after) = finishedRun("run-1", outcome: outcome, error: "boom")
            XCTAssertEqual(
                MokunUserNotification.actions(previous: before, next: after, appIsActive: false, originOf: { _ in self.scheduleOrigin }),
                [],
                "\(outcome): the chat runtime's recentEnds are the one source, so nothing notifies twice"
            )
        }
        let (before, after) = finishedRun("chat-1")
        XCTAssertEqual(MokunUserNotification.actions(previous: before, next: after, appIsActive: false).count, 1, "an ordinary chat keeps its notification")
    }

    private func end(_ id: String, at: Double = 100, status: String = "completed", notifies: Bool = true) -> AgentsStatus.RunEnd {
        AgentsStatus.RunEnd(sessionId: id, agent: "daily", title: "Daily", projectId: "p1", status: status, endedAt: at, notifies: notifies)
    }

    func testTheFirstStatusOnlyTakesTheBaseline() {
        var tracker = MokunUserNotification.RunEndTracker()
        XCTAssertEqual(tracker.fresh([end("old-1"), end("old-2")]), [], "runs that ended before the app looked do not notify")
        XCTAssertEqual(tracker.fresh([end("old-1"), end("old-2")]), [])
    }

    func testANewEntryNotifiesOnceAndANewEndOfTheSameRunChatDoesAgain() {
        var tracker = MokunUserNotification.RunEndTracker()
        _ = tracker.fresh([end("a")])
        let fresh = tracker.fresh([end("b", at: 200), end("a")])
        XCTAssertEqual(fresh.map(\.sessionId), ["b"])
        XCTAssertEqual(tracker.fresh([end("b", at: 200), end("a")]), [], "seen by sessionId + endedAt")
        XCTAssertEqual(tracker.fresh([end("b", at: 300), end("b", at: 200), end("a")]).map(\.endedAt), [300], "a continued run chat ends again")

        let actions = MokunUserNotification.agentRunEndActions(fresh, level: .all, appIsActive: false, focusedSessionId: nil)
        XCTAssertEqual(actions, [.post(id: MokunUserNotification.runIdentifier("b"), title: "Daily", body: "Response ready.", sessionId: "b")])
    }

    func testTheRuntimesVerdictDecidesAndTheGlobalLevelStillApplies() {
        let quiet = end("q", notifies: false)
        let failed = end("f", status: "failed")
        let done = end("d")
        XCTAssertEqual(MokunUserNotification.agentRunEndActions([quiet], level: .all, appIsActive: false, focusedSessionId: nil), [], "notifies == false posts nothing")
        let all = MokunUserNotification.agentRunEndActions([failed, done], level: .all, appIsActive: false, focusedSessionId: nil)
        XCTAssertEqual(all.count, 2)
        let important = MokunUserNotification.agentRunEndActions([failed, done], level: .important, appIsActive: false, focusedSessionId: nil)
        XCTAssertEqual(important.count, 1, "a completion is not important")
        XCTAssertEqual(MokunUserNotification.agentRunEndActions([failed, done], level: .off, appIsActive: false, focusedSessionId: nil), [])
        XCTAssertEqual(
            MokunUserNotification.agentRunEndActions([done], level: .all, appIsActive: true, focusedSessionId: "d"), [],
            "the chat on screen in the front app needs no notice"
        )
    }

    func testABlockedRunThatNotifiesCountsAsImportant() {
        let blocked = end("blocked:daily:1", status: "blocked")
        XCTAssertEqual(
            MokunUserNotification.agentRunEndActions([blocked], level: .important, appIsActive: false, focusedSessionId: nil),
            [.postAgentBlocked(
                id: MokunUserNotification.runIdentifier("blocked:daily:1"), title: "Daily",
                body: String(localized: "The run could not be started."), agent: blocked.agent, projectId: blocked.projectId
            )]
        )
        let tapped = MokunUserNotification.blockedAgent(in: [MokunUserNotification.agentNameKey: "daily", MokunUserNotification.agentProjectKey: ""])
        XCTAssertEqual(tapped?.name, "daily")
        XCTAssertNil(tapped?.projectId)
        XCTAssertNil(MokunUserNotification.blockedAgent(in: [MokunUserNotification.sessionIdKey: "chat"]))
    }

    func testARunEndInTheChatRuntimeNotifiesWhileTheCodeTabIsInFront() throws {
        let codeRuntime = status()
        let chat = AgentsStatus(waiting: [], nextRuns: [], keepAlive: true, recentEnds: [])
        let afterRun = AgentsStatus(waiting: [], nextRuns: [], keepAlive: true, recentEnds: [end("sched-1", at: 500)])
        var tracker = MokunUserNotification.RunEndTracker()
        func seen(_ probed: AgentsStatus?) -> [AgentsStatus.RunEnd] {
            tracker.fresh(AgentKeepAlive.mirrored(incoming: codeRuntime, activeMode: .code, probed: probed)?.recentEnds ?? [])
        }
        XCTAssertEqual(seen(chat), [], "baseline")
        let fresh = seen(afterRun)
        XCTAssertEqual(fresh.map(\.sessionId), ["sched-1"], "the code runtime's own status plays no part")
        XCTAssertEqual(MokunUserNotification.agentRunEndActions(fresh, level: .all, appIsActive: true, focusedSessionId: "code-chat").count, 1)
    }

    func testRecentEndsAndTheStatusEntryFactsDecodeTolerantly() throws {
        let decoded = try JSONDecoder().decode(AgentsStatus.self, from: Data("""
        {"waiting":[],"nextRuns":[],"keepAlive":false,
         "agents":[{"name":"daily","title":"Daily","projectId":"p1","paused":false,"notifyMode":"when_result",
                    "didNotRun":{"code":"missed","at":1700000000000}}],
         "recentEnds":[{"sessionId":"s","agent":"daily","title":"Daily","projectId":"p1","status":"failed","endedAt":5,"notifies":true},{"title":"no id"}]}
        """.utf8))
        XCTAssertEqual(decoded.recentEnds.map(\.sessionId), ["s"])
        XCTAssertTrue(decoded.recentEnds[0].failed)
        XCTAssertEqual(decoded.agents[0].notifyMode, "when_result")
        XCTAssertEqual(decoded.agents[0].didNotRun?.code, "missed")
        let old = try JSONDecoder().decode(AgentsStatus.self, from: Data(#"{"waiting":[],"nextRuns":[],"keepAlive":false}"#.utf8))
        XCTAssertTrue(old.recentEnds.isEmpty)
    }

    func testTheGlobalLevelStillSilencesAgentRuns() {
        XCTAssertEqual(
            MokunUserNotification.agentRunEndActions([end("f", status: "failed")], level: .off, appIsActive: false, focusedSessionId: nil),
            []
        )
    }

    func testAWaitingAgentRunCarriesTheAnswerButtons() {
        var next = MokunUserNotification.Snapshot(sessionId: "other")
        next.backgroundAsks = ["run-1": .init(permission: true, userInput: false)]
        let actions = MokunUserNotification.actions(
            previous: .init(sessionId: "other"), next: next, appIsActive: false,
            titleOf: { _ in "Daily" },
            originOf: { _ in self.scheduleOrigin }
        )
        XCTAssertEqual(actions, [.postAgentWaiting(
            id: MokunUserNotification.backgroundPermissionIdentifier("run-1"),
            title: "Mokun needs you", body: "Daily needs approval", sessionId: "run-1"
        )])
        let plain = MokunUserNotification.actions(previous: .init(sessionId: "other"), next: next, appIsActive: false, titleOf: { _ in "Chat" })
        XCTAssertEqual(plain.count, 1)
        if case .post = plain[0] {} else { XCTFail("an ordinary chat keeps the plain notification") }
    }

    func testNotificationButtonsMapToTheAnswers() {
        XCTAssertEqual(MokunUserNotification.agentChoice(forAction: MokunUserNotification.agentOnceActionId), .once)
        XCTAssertEqual(MokunUserNotification.agentChoice(forAction: MokunUserNotification.agentAlwaysActionId), .always)
        XCTAssertEqual(MokunUserNotification.agentChoice(forAction: MokunUserNotification.agentEndActionId), .end)
        XCTAssertNil(MokunUserNotification.agentChoice(forAction: "com.apple.UNNotificationDefaultActionIdentifier"))
    }

    // MARK: Menu content

    func testTheTrayIsTheRuntimesAndDecodesTolerantly() throws {
        let decoded = try JSONDecoder().decode(AgentsStatus.self, from: Data("""
        {"waiting":[],"unreadCount":2,"paused":true,"nextRuns":[],"keepAlive":true,
         "tray":{"waiting":[{"sessionId":"run-1","projectId":"p1","title":"Daily","label":"Wants to use Bash."},{"title":"no id"}],
                 "agents":[{"name":"daily","title":"Daily","projectId":"p1","paused":false,"nextRunText":"Tomorrow, 08:00"},
                           {"name":"notes","title":"Notes","projectId":"p1","paused":true}],
                 "pausedAll":true}}
        """.utf8))
        XCTAssertEqual(decoded.unreadCount, 2)
        XCTAssertTrue(decoded.paused)
        let tray = try XCTUnwrap(decoded.tray)
        XCTAssertEqual(tray.waiting.map(\.sessionId), ["run-1"])
        XCTAssertEqual(tray.waiting.first?.label, "Wants to use Bash.")
        XCTAssertEqual(tray.agents.map(\.name), ["daily", "notes"])
        XCTAssertEqual(tray.agents.first?.nextRunText, "Tomorrow, 08:00")
        XCTAssertNil(tray.agents.last?.nextRunText)
        XCTAssertTrue(tray.pausedAll)
        XCTAssertEqual(AgentsBackgroundModel(status: decoded).tray, tray)
        XCTAssertEqual(AgentsBackgroundModel().tray, .empty)

        let old = try JSONDecoder().decode(
            AgentsStatus.self,
            from: Data(#"{"waiting":[],"nextRuns":[],"keepAlive":false}"#.utf8)
        )
        XCTAssertEqual(old.unreadCount, 0)
        XCTAssertFalse(old.paused)
        XCTAssertTrue(old.agents.isEmpty)
        XCTAssertNil(old.tray)
    }

    func testAWaitingAskFromTheChatRuntimeNotifiesInCodeMode() {
        var item = waitingItem("run-9")
        let unnamed = MokunUserNotification.Snapshot.from(state: nil, waiting: [item])
        XCTAssertNil(unnamed.backgroundAsks["run-9"]?.detail, "a raw tool name is no ask a person can answer")
        item.toolLabel = "Terminal"
        let snapshot = MokunUserNotification.Snapshot.from(state: nil, waiting: [item])
        XCTAssertEqual(snapshot.backgroundAsks["run-9"]?.permission, true)
        XCTAssertEqual(snapshot.backgroundAsks["run-9"]?.agentRun, true)
        let actions = MokunUserNotification.actions(
            previous: .empty, next: snapshot, appIsActive: false, titleOf: { _ in "Daily" }
        )
        XCTAssertEqual(actions, [.postAgentWaiting(
            id: MokunUserNotification.backgroundPermissionIdentifier("run-9"),
            title: "Mokun needs you", body: "Daily needs approval — Wants to use Terminal.", sessionId: "run-9", offersAlways: true
        )], "the answer buttons come with it although no loaded session names the run")
    }

    func testRunAndAgentDecodeQuietNotifyModeAndPause() throws {
        let run = try JSONDecoder().decode(
            AgentRunInfo.self,
            from: Data(#"{"sessionId":"s","agent":"a","trigger":"schedule","startedAt":1,"status":"completed","quiet":true,"notifyMode":"when_result"}"#.utf8)
        )
        XCTAssertEqual(run.quiet, true)
        XCTAssertEqual(run.notifyMode, "when_result")
        let agent = try JSONDecoder().decode(
            AgentSummary.self,
            from: Data(#"{"name":"a","notify":{"mode":"never","done":false},"notifyMode":"never","paused":true}"#.utf8)
        )
        XCTAssertEqual(agent.notifyMode, "never")
        XCTAssertTrue(agent.paused)
    }

    func testMenuBarGlyphsAreTemplateImages() {
        for attention in [false, true] {
            let image = AgentMenuBarGlyph.image(attention: attention)
            XCTAssertTrue(image.isTemplate, "a coloured status icon would ignore the menu bar's light and dark")
            XCTAssertEqual(image.size.width, AgentMenuBarGlyph.side)
            XCTAssertTrue(image.isValid)
        }
    }

    // MARK: Answers

    func testAlwaysAllowNeedsARuleAndTheScopeFollowsTheAgent() {
        XCTAssertTrue(AgentWaitingAnswer.canAlwaysAllow(waitingItem()))
        XCTAssertFalse(AgentWaitingAnswer.canAlwaysAllow(waitingItem(rule: nil)))
        XCTAssertNil(AgentWaitingAnswer.grantScope(for: waitingItem(), agents: []), "an agent that is not listed has no scope to guess")
        let user = AgentSummary(name: "Daily", title: "Daily", source: "user")
        XCTAssertEqual(AgentWaitingAnswer.grantScope(for: waitingItem(), agents: [user]), .user)
    }

    // MARK: Login item

    func testLoginItemIsOffUntilTheUserTurnsItOn() {
        let service = StubLoginItems()
        let model = LoginItemModel(service: service)
        XCTAssertFalse(model.isOn)
        model.setEnabled(true)
        XCTAssertTrue(model.isOn)
        XCTAssertEqual(model.status, .enabled)
        model.setEnabled(false)
        XCTAssertFalse(model.isOn)
    }

    func testLoginItemSurfacesApprovalAndFailure() {
        let service = StubLoginItems()
        service.registerResult = .requiresApproval
        let model = LoginItemModel(service: service)
        model.setEnabled(true)
        XCTAssertEqual(model.status, .requiresApproval)
        XCTAssertTrue(model.isOn, "registered, only waiting for the user's approval in System Settings")
        model.openSystemSettings()
        XCTAssertTrue(service.openedSettings)

        let failing = StubLoginItems()
        failing.failure = APIError.serverError("denied")
        let second = LoginItemModel(service: failing)
        second.setEnabled(true)
        XCTAssertNotNil(second.error)
        XCTAssertFalse(second.isOn)
    }

    // MARK: Preflight wire

    func testBlockedRunsAndPreflightDiagnosticsDecode() throws {
        let run = try JSONDecoder().decode(AgentRunInfo.self, from: Data("""
        {"sessionId":"blocked:a:1","agent":"a","trigger":"schedule","startedAt":1,"status":"blocked",
         "problems":[{"code":"model_unreachable","subject":"qwen"}],"deliveredFile":"library/agent-runs/a/x.md"}
        """.utf8))
        XCTAssertEqual(run.status, .blocked)
        XCTAssertEqual(AgentStatusPill.make(for: run), .blocked)

        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data("""
        {"name":"a","session":"same","deliver":["file"],"diagnostics":[{"code":"folder_missing","subject":"/x"},7]}
        """.utf8))
        XCTAssertEqual(agent.session, "same")
        XCTAssertEqual(agent.mode, "agent")
        XCTAssertEqual(agent.deliver, ["file"])
        XCTAssertEqual(agent.diagnostics, [AgentDiagnostic(code: "folder_missing", subject: "/x")])

        let bare = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"b"}"#.utf8))
        XCTAssertEqual(bare.session, "new")
        let job = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"j","mode":"script","script":"make"}"#.utf8))
        XCTAssertEqual(job.mode, "script")
        XCTAssertEqual(job.script, "make")
        XCTAssertTrue(bare.diagnostics.isEmpty)

        let status = try JSONDecoder().decode(AgentsStatus.self, from: Data("""
        {"waiting":[],"nextRuns":[],"keepAlive":true,
         "agents":[{"name":"a","title":"A","projectId":"p","diagnostics":[{"code":"mcp_not_connected","subject":"linear"}]}]}
        """.utf8))
        XCTAssertEqual(status.agents.first?.diagnostics.first?.code, "mcp_not_connected")
    }

    func testGrantsDescriptionDecodesTolerantly() throws {
        let described = try JSONDecoder().decode(AgentGrantsDescription.self, from: Data("""
        {"success":true,"summary":"S","items":[{"rule":"Read","section":"files","family":"files_read","access":"read","label":"L"},{}]}
        """.utf8))
        XCTAssertEqual(described.summary, "S")
        XCTAssertEqual(described.items.count, 1)
    }

    func testDryRunSuggestionsAndTriggerSummariesDecode() throws {
        let run = try JSONDecoder().decode(AgentRunInfo.self, from: Data("""
        {"sessionId":"s","agent":"a","trigger":"test","startedAt":1,"status":"completed","dryRun":true,
         "wouldDo":[{"tool":"workspace_delete","label":"L","access":"delete","rule":"Delete(//x/**)","argsSummary":"x"}],
         "neededGrants":["Delete(//x/**)"]}
        """.utf8))
        XCTAssertEqual(run.dryRun, true)
        XCTAssertEqual(run.wouldDo?.first?.access, .delete)
        XCTAssertEqual(run.neededGrants, ["Delete(//x/**)"])
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data("""
        {"name":"a","title":"A","triggers":[{"kind":"schedule","every":"day","at":"08:00","summary":"Every day at 08:00"},{"kind":"zzz","summary":"dropped"}],
         "grants":[],"grantSuggestions":[{"rule":"WebFetch","basis":"domains","count":3,"examples":["a.org"]}]}
        """.utf8))
        XCTAssertEqual(agent.triggerSummaries.count, agent.triggers.count)
        XCTAssertEqual(agent.triggerSummaries.first, "Every day at 08:00")
        XCTAssertEqual(agent.grantSuggestions.first?.count, 3)
        let preview = try JSONDecoder().decode(AgentTriggerPreview.self, from: Data(#"{"success":true,"valid":false,"error":"bad","summary":"","next":[]}"#.utf8))
        XCTAssertFalse(preview.valid)
        XCTAssertEqual(preview.error, "bad")
    }

    func testAgentDraftDecodesTolerantly() throws {
        let draft = try JSONDecoder().decode(AgentDraftResult.self, from: Data("""
        {"success":true,"draft":{"title":"T","name":"","description":"d","prompt":"p",
         "triggers":[{"kind":"schedule","every":"day","at":"08:00"},{"kind":"zzz"}],
         "tools":["web_fetch"],"grants":["WebFetch"],"notifyMode":"when_result"},
         "warnings":[{"code":"name_invalid","subject":"explore"}]}
        """.utf8))
        XCTAssertEqual(draft.name, "")
        XCTAssertEqual(draft.triggers.count, 1)
        XCTAssertEqual(draft.notifyMode, "when_result")
        XCTAssertEqual(draft.warnings.first?.code, "name_invalid")
        XCTAssertThrowsError(try JSONDecoder().decode(AgentDraftResult.self, from: Data(#"{"success":false,"error":"cut"}"#.utf8)))
    }

    func testBundledTemplatesAndChatSeedDecodeTolerantly() throws {
        let list = try JSONDecoder().decode(AgentTemplateListResult.self, from: Data("""
        {"success":true,"templates":[
          {"id":"page-watcher","category":"watchers","handle":"page-watcher","title":"Page watcher",
           "description":"d","instruction":"Open the page","triggers":[{"kind":"schedule","every":"hour","at":"00:00","hours":6},{"kind":"zzz"}],
           "tools":["WebFetch"],"grants":["WebFetch"],"notifyMode":"when_result","session":"same","deliver":[],
           "connectors":["linear"],"setup":["text"]},
          {"id":"broken"}]}
        """.utf8))
        XCTAssertEqual(list.templates.count, 1)
        XCTAssertEqual(list.templates[0].triggers.count, 1)
        XCTAssertEqual(list.templates[0].session, "same")
        let seed = try JSONDecoder().decode(ChatAgentSeed.self, from: Data(#"{"success":true,"firstUserMessage":"hi","toolNames":["a"]}"#.utf8))
        XCTAssertEqual(seed.firstUserMessage, "hi")
        XCTAssertEqual(seed.toolNames, ["a"])
    }

    func testOnceAndCronTriggersSurviveDecodeAndEncode() throws {
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data("""
        {"name":"a","doneTriggers":[0],"triggers":[
          {"kind":"schedule","every":"once","at":"2026-11-10T09:15"},
          {"kind":"schedule","every":"cron","cron":"0 8 * * 1-5"}]}
        """.utf8))
        XCTAssertEqual(agent.triggers.count, 2)
        XCTAssertEqual(agent.doneTriggers, [0])
        let json = agent.triggers.map(\.json)
        XCTAssertEqual(json[0]["at"] as? String, "2026-11-10T09:15")
        XCTAssertNil(json[1]["at"])
        XCTAssertEqual(json[1]["cron"] as? String, "0 8 * * 1-5")

        let run = try JSONDecoder().decode(AgentRunInfo.self, from: Data(
            #"{"sessionId":"s","agent":"a","trigger":"schedule","startedAt":1,"status":"completed","deliveryError":"EACCES"}"#.utf8))
        XCTAssertEqual(run.deliveryError, "EACCES")
    }
    // MARK: Round 3

    func testAnotherSurfaceUsesTheChatRuntimesOwnStatus() {
        let stale = status(keepAlive: false)
        let probed = status(keepAlive: true)
        XCTAssertEqual(AgentKeepAlive.mirrored(incoming: nil, activeMode: .code, probed: probed), probed,
                       "a launch in Code mode still keeps the app alive")
        XCTAssertNil(AgentKeepAlive.mirrored(incoming: stale, activeMode: .code, probed: nil),
                     "a crashed chat runtime leaves no stale status behind")
        XCTAssertEqual(AgentKeepAlive.mirrored(incoming: probed, activeMode: .chat, probed: stale), probed)
    }

    func testTheProbeBacksOffWithNoSchedulesAndRestsWhileTheAppIsInactive() {
        let busy = AgentStatusProbe.step(appActive: false, last: status(keepAlive: true))
        XCTAssertEqual(busy, .init(fetch: true, next: AgentStatusProbe.pollInterval), "a schedule is watched even in the background")
        XCTAssertTrue(AgentStatusProbe.step(appActive: false, last: status(waiting: [waitingItem()])).fetch, "a waiting ask needs its notification")
        let idle = AgentStatusProbe.step(appActive: true, last: status(keepAlive: false))
        XCTAssertEqual(idle, .init(fetch: true, next: AgentStatusProbe.idleInterval))
        XCTAssertGreaterThan(AgentStatusProbe.idleInterval, AgentStatusProbe.pollInterval)
        XCTAssertFalse(AgentStatusProbe.step(appActive: false, last: nil).fetch, "no schedules and no window: nothing to ask")
    }

    func testTheProbeReadsTheActionResultAndRefusesAnError() throws {
        let ok = Data(#"{"id":"1","result":{"waiting":[{"sessionId":"s","agent":"a","title":"A","projectId":"p","askId":"c1"}],"nextRuns":[],"keepAlive":true}}"#.utf8)
        let decoded = try XCTUnwrap(AgentStatusProbe.decode(ok))
        XCTAssertTrue(decoded.keepAlive)
        XCTAssertEqual(decoded.waiting.first?.askId, "c1")
        XCTAssertNil(AgentStatusProbe.decode(Data(#"{"id":"1","error":{"message":"no"}}"#.utf8)))
        let request = try XCTUnwrap(AgentStatusProbe.request(port: 4711, token: "t"))
        XCTAssertEqual(request.url?.absoluteString, "http://127.0.0.1:4711/api/action")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Mokun-Token"), "t")
        XCTAssertFalse(request.value(forHTTPHeaderField: "X-Mokun-Ui-Locale")?.isEmpty ?? true, "the runtime words the tray in the UI language")
    }

    func testOneMissedProbeKeepsTheStatusAndTheSecondClearsIt() {
        let kept = status(keepAlive: true)
        let first = AgentStatusProbe.settle(fetched: nil, kept: kept, misses: 0, appActive: true)
        XCTAssertEqual(first.status, kept)
        XCTAssertEqual(first.next, AgentStatusProbe.pollInterval, "a failure is retried soon, not at the idle pace")
        let second = AgentStatusProbe.settle(fetched: nil, kept: first.status, misses: first.misses, appActive: true)
        XCTAssertNil(second.status)
        XCTAssertEqual(second.next, AgentStatusProbe.idleInterval, "nothing left to watch: no hammering a runtime that is down")
        let back = AgentStatusProbe.settle(fetched: kept, kept: nil, misses: second.misses, appActive: true)
        XCTAssertEqual(back.status, kept)
        XCTAssertEqual(back.misses, 0)
    }

    func testTheProbeRestartsOnlyWhenTheSurfaceOrTheChatRuntimeChanges() {
        let down = AgentStatusProbe.restartKey(chatIsActive: false, chatRuntime: nil)
        let up = AgentStatusProbe.restartKey(chatIsActive: false, chatRuntime: (4711, "t"))
        XCTAssertNotEqual(down, up)
        XCTAssertEqual(up, AgentStatusProbe.restartKey(chatIsActive: false, chatRuntime: (4711, "t")))
        XCTAssertNotEqual(up, AgentStatusProbe.restartKey(chatIsActive: false, chatRuntime: (4712, "t")))
        XCTAssertEqual(AgentStatusProbe.restartKey(chatIsActive: true, chatRuntime: nil), AgentStatusProbe.restartKey(chatIsActive: true, chatRuntime: (1, "x")))
    }

    func testTheMenuBarOutlivesTheChatRuntimeWhileAgentsWereKnown() {
        XCTAssertFalse(AgentKeepAlive.showsMenuBar(nil))
        XCTAssertTrue(AgentKeepAlive.showsMenuBar(nil, agentsKnown: true), "\"Open Mokun Chat\" stays reachable")
        XCTAssertFalse(AgentKeepAlive.showsMenuBar(status(), agentsKnown: true), "an answer with nothing to show wins")
        XCTAssertTrue(AgentKeepAlive.agentsKnown(after: status(keepAlive: true), previous: false))
        XCTAssertTrue(AgentKeepAlive.agentsKnown(after: nil, previous: true), "no answer keeps the last verdict")
        XCTAssertFalse(AgentKeepAlive.agentsKnown(after: status(), previous: true))
    }

    func testATrayAgentThatNeedsTrustSaysSo() throws {
        let decoded = try JSONDecoder().decode(AgentsStatus.self, from: Data(#"""
        {"waiting":[],"nextRuns":[],"keepAlive":true,
         "tray":{"agents":[{"name":"a","needsTrust":true},{"name":"b","needsTrust":"yes"},{"name":"c"}]}}
        """#.utf8))
        XCTAssertEqual(decoded.tray?.agents.map(\.needsTrust), [true, false, false])
    }

    func testANotificationNamesTheAskItWasPostedFor() {
        var next = MokunUserNotification.Snapshot(sessionId: "other")
        next.backgroundAsks = ["run-1": .init(permission: true, userInput: false, askId: "c2")]
        var before = MokunUserNotification.Snapshot(sessionId: "other")
        before.backgroundAsks = ["run-1": .init(permission: true, userInput: false, askId: "c1")]
        let actions = MokunUserNotification.actions(
            previous: before, next: next, appIsActive: false, titleOf: { _ in "Daily" }, originOf: { _ in self.scheduleOrigin }
        )
        XCTAssertEqual(actions, [.postAgentWaiting(
            id: MokunUserNotification.backgroundPermissionIdentifier("run-1"),
            title: "Mokun needs you", body: "Daily needs approval", sessionId: "run-1", askId: "c2"
        )], "a replaced ask posts again, for the new ask")
    }

    func testAnAnswerIsRefusedWhenThePendingAskMovedOn() {
        final class Api: AgentsAPI {
            func listAgents() async throws -> [AgentSummary] { [] }
            func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
            func deleteAgent(scope: AgentScope, name: String) async throws {}
            func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "" }
            func listAgentRuns(name: String) async throws -> [AgentRunInfo] { [] }
            func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] { [] }
            func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {}
            func setAgentsPaused(_ paused: Bool) async throws {}
            func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
            func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo {
                ModelServingSlotsInfo(locality: "remote", slots: nil)
            }
            func runDigest(sessionId: String) async throws -> AgentRunDigest { AgentRunDigest(tools: [], steps: [], excerpt: nil) }
            var answered: [(String?, Bool)] = []
            var failure: Error?
            func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {
                answered.append((askId, allowed))
                if let failure { throw failure }
            }
            func endAgentRun(sessionId: String) async throws {}
        }
        // Stale: the runtime says so and the message names what to do.
        let message = AgentAskError.stale.localizedDescription
        XCTAssertFalse(message.isEmpty)
        XCTAssertEqual(AgentWaitingAnswer.staleAskCode, "stale_ask")
        let item = AgentsStatus.Waiting(sessionId: "s", agent: "daily", title: "Daily", projectId: "p", rememberRule: "Bash(ls)", askId: "c1")
        XCTAssertNil(AgentWaitingAnswer.grantScope(for: item, agents: []), "an unlisted agent has no scope to guess")
        XCTAssertEqual(AgentWaitingAnswer.grantScope(for: item, agents: [AgentSummary(name: "Daily", title: "D")]), .project)
        let api = Api()
        let expectation = expectation(description: "answered")
        Task { @MainActor in
            try? await AgentWaitingAnswer.perform(.once, item: item, scope: nil, api: api)
            // "Always allow" with no scope fails and answers nothing.
            do {
                try await AgentWaitingAnswer.perform(.always, item: item, scope: nil, api: api)
                XCTFail("must not guess a scope")
            } catch {}
            expectation.fulfill()
        }
        wait(for: [expectation], timeout: 2)
        XCTAssertEqual(api.answered.count, 1)
        XCTAssertEqual(api.answered.first?.0, "c1")
    }

    func testTheWaitingNotificationNamesTheAskAndOffersAlwaysOnlyWithIt() {
        let named = AgentsStatus.Waiting(sessionId: "run-3", agent: "daily", title: "Daily", projectId: "p1", toolName: "Bash", toolLabel: "Run a command", reason: nil, rememberRule: "Bash(git status)", askId: "c1")
        var snapshot = MokunUserNotification.Snapshot.from(state: nil, waiting: [named])
        XCTAssertEqual(snapshot.backgroundAsks["run-3"]?.detail, "Wants to use Run a command.")
        var actions = MokunUserNotification.actions(previous: .empty, next: snapshot, appIsActive: false, titleOf: { _ in "Daily" })
        XCTAssertEqual(actions, [.postAgentWaiting(
            id: MokunUserNotification.backgroundPermissionIdentifier("run-3"),
            title: "Mokun needs you", body: "Daily needs approval — Wants to use Run a command.", sessionId: "run-3", askId: "c1", offersAlways: true
        )])

        let noRule = AgentsStatus.Waiting(sessionId: "run-4", agent: "daily", title: "Daily", projectId: "p1", toolName: "Bash", reason: "Wants to list files.", rememberRule: nil, askId: "c2")
        snapshot = MokunUserNotification.Snapshot.from(state: nil, waiting: [noRule])
        actions = MokunUserNotification.actions(previous: .empty, next: snapshot, appIsActive: false, titleOf: { _ in "Daily" })
        guard case .postAgentWaiting(_, _, let body, _, _, let offersAlways, _) = actions.first else { return XCTFail("an agent ask posts with buttons") }
        XCTAssertEqual(body, "Daily needs approval — Wants to list files.")
        XCTAssertFalse(offersAlways, "nothing to remember, so no permanent allow")

        let unnamed = AgentsStatus.Waiting(sessionId: "run-5", agent: "daily", title: "Daily", projectId: "p1", rememberRule: "Bash(git status)", askId: "c3")
        snapshot = MokunUserNotification.Snapshot.from(state: nil, waiting: [unnamed])
        actions = MokunUserNotification.actions(previous: .empty, next: snapshot, appIsActive: false, titleOf: { _ in "Daily" })
        guard case .postAgentWaiting(_, _, let plain, _, _, let always, _) = actions.first else { return XCTFail("an agent ask posts with buttons") }
        XCTAssertEqual(plain, "Daily needs approval")
        XCTAssertFalse(always, "an ask the notification cannot name is never allowed for good from it")
    }

    // MARK: Dry run question

    private func dryRunItem(_ json: String = #"{"hint":"destructive","argsSummary":"id: 4"}"#) throws -> AgentsStatus.Waiting {
        try JSONDecoder().decode(AgentsStatus.Waiting.self, from: Data("""
        {"sessionId":"dry-1","agent":"daily","title":"Daily","projectId":"p1","toolName":"mcp_tracker_close_issue",
         "toolLabel":"Close an issue","askId":"c9","dryRun":\(json)}
        """.utf8))
    }

    func testADryRunQuestionHasTwoAnswersAndNothingToRemember() throws {
        let item = try dryRunItem()
        XCTAssertEqual(item.dryRun?.hint, .destructive)
        XCTAssertEqual(item.dryRun?.argsSummary, "id: 4")
        XCTAssertFalse(item.canRemember, "the runtime offers no rule for a dry run's question")
        XCTAssertEqual(item.askText, "Simulation: run Close an issue for real?")
        XCTAssertEqual(try dryRunItem(#"{"hint":"sideways"}"#).dryRun?.hint, nil, "a claim this client does not know is no claim")
        XCTAssertNil(try dryRunItem("{}").dryRun?.argsSummary)
    }

    func testRunForRealAllowsAndSkipDeniesWithoutEndingTheRun() async throws {
        final class Api: AgentActionsAPI {
            var answered: [(String?, Bool)] = []
            var ended = false
            func listAgents(projectId: String?) async throws -> [AgentSummary] { [] }
            func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "" }
            func setAgentsPaused(_ paused: Bool) async throws {}
            func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
            func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws { answered.append((askId, allowed)) }
            func endAgentRun(sessionId: String) async throws { ended = true }
        }
        let api = Api()
        let item = try dryRunItem()
        try await AgentWaitingAnswer.perform(.once, item: item, scope: nil, api: api)
        try await AgentWaitingAnswer.perform(.skip, item: item, scope: nil, api: api)
        XCTAssertEqual(api.answered.map(\.1), [true, false])
        XCTAssertEqual(api.answered.map(\.0), ["c9", "c9"])
        XCTAssertFalse(api.ended, "skipping a tool does not end the dry run")
    }

    func testTheNotificationForADryRunQuestionOffersRunForRealAndSkip() throws {
        let snapshot = MokunUserNotification.Snapshot.from(state: nil, waiting: [try dryRunItem()])
        let actions = MokunUserNotification.actions(previous: .empty, next: snapshot, appIsActive: false, titleOf: { _ in "Daily" })
        XCTAssertEqual(actions, [.postAgentWaiting(
            id: MokunUserNotification.backgroundPermissionIdentifier("dry-1"),
            title: "Mokun needs you", body: "Daily needs approval — Simulation: run Close an issue for real?", sessionId: "dry-1",
            askId: "c9", offersAlways: false, dryRun: true
        )])
        XCTAssertEqual(MokunUserNotification.agentChoice(forAction: MokunUserNotification.agentSkipActionId), .skip)
        XCTAssertEqual(MokunUserNotification.agentChoice(forAction: MokunUserNotification.agentOnceActionId), .once)
    }

    func testAWouldDoWithoutAnAccessIsASkippedMcpCall() throws {
        let run = try JSONDecoder().decode(AgentRunInfo.self, from: Data("""
        {"sessionId":"s","agent":"a","trigger":"test","startedAt":1,"status":"completed","dryRun":true,
         "wouldDo":[{"tool":"mcp_tracker_close_issue","label":"Close an issue","rule":"mcp__tracker__close_issue","argsSummary":"id: 4"},
                    {"tool":"workspace_write","label":"Write a.md","access":"write","rule":"Write(//x/**)","argsSummary":"a.md"}],
         "neededGrants":["mcp__tracker__list"]}
        """.utf8))
        XCTAssertEqual(run.wouldDo?.map(\.access), [nil, .write])
        XCTAssertEqual(run.wouldDo?.first?.argsSummary, "id: 4")
        XCTAssertEqual(AgentDryRunResult.make(run).neededGrants, ["mcp__tracker__list"])
    }

}
