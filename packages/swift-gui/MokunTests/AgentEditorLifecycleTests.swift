import XCTest
@testable import Mokun

@MainActor
final class AgentEditorLifecycleTests: XCTestCase {
    private func agent(_ name: String = "daily") -> AgentSummary {
        AgentSummary(name: name, title: name.capitalized, description: "d", prompt: "do it", source: "project", readOnly: false)
    }

    private func liveDryRun(_ api: StubAgentsAPI) {
        var live = AgentRunInfo(sessionId: "session-1", agent: "daily", trigger: .test, startedAt: 1_000, status: .running)
        live.dryRun = true
        api.runs = [live]
    }

    func testReplacingTheOpenEditorStopsTheOldOnesDryRun() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        liveDryRun(api)
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        let old = try XCTUnwrap(model.editor)
        old.startDryRun()
        await waitUntil("dry run followed") { old.isDryRunning && old.dryRun?.status == .running }

        model.beginNew()
        XCTAssertFalse(model.editor === old)
        await waitUntil("old poll ended") { !old.isDryRunning }
    }

    func testStopWatchingEndsTheDryRunPollAndFreesTheButton() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        liveDryRun(api)
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        let editor = try XCTUnwrap(model.editor)
        editor.startDryRun()
        await waitUntil("following") { editor.isDryRunning && editor.dryRun?.status == .running }
        editor.stopWatchingDryRun()
        await waitUntil("poll ended") { !editor.isDryRunning }
        XCTAssertTrue(editor.canDryRun)
    }

    func testRunNowFiresOnceWhileTheRequestIsInFlight() async {
        let api = StubAgentsAPI()
        let daily = agent()
        api.agents = [daily]
        let model = AgentsViewModel(api: api)
        model.runNow(daily)
        model.runNow(daily)
        await waitUntil("started") { model.starting.isEmpty && api.calls.contains("run:daily:false") }
        XCTAssertEqual(api.calls.filter { $0 == "run:daily:false" }.count, 1)
    }

    func testEditsMadeWhileSavingStayUnsavedChanges() async throws {
        let api = StubAgentsAPI()
        let daily = agent()
        api.agents = [daily]
        let model = AgentsViewModel(api: api)
        model.edit(daily)
        let editor = try XCTUnwrap(model.editor)
        api.holdNextSave = true
        editor.save()
        await waitUntil("save in flight") { editor.isSaving && api.saveGate != nil }
        editor.draft.prompt = "typed while the save was in flight"
        api.saveGate?.resume()
        api.saveGate = nil
        await waitUntil("save done") { !editor.isSaving }
        XCTAssertTrue(editor.hasUnsavedChanges, "the baseline is what was sent, not the draft after the await")
    }

    func testPollBackoffGrowsToItsCeilingResetsOnNewsAndEndsAfterAFailureRun() {
        var backoff = PollBackoff(start: .seconds(1), ceiling: .seconds(4), failureLimit: 3)
        backoff.answered()
        XCTAssertEqual(backoff.wait, .seconds(2))
        backoff.answered()
        backoff.answered()
        XCTAssertEqual(backoff.wait, .seconds(4))
        backoff.answered(progressed: true)
        XCTAssertEqual(backoff.wait, .seconds(1))
        XCTAssertFalse(backoff.failed())
        XCTAssertFalse(backoff.failed())
        backoff.answered()
        XCTAssertFalse(backoff.failed(), "an answer resets the run of failures")
        XCTAssertFalse(backoff.failed())
        XCTAssertTrue(backoff.failed())
    }

    // MARK: Results rows

    private func inboxRun(_ status: AgentRunStatus, session: String) -> AgentInboxRun {
        AgentInboxRun(sessionId: session, agent: "daily", title: "Daily", projectId: "p1", status: status, startedAt: 1_000)
    }

    func testARunWithoutAChatOpensTheAgentsEditorWithTheCheck() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { !model.agents.isEmpty }
        var opened: [String] = []
        model.onOpenSession = { opened.append($0) }

        model.open(inboxRun(.skipped, session: "skipped:daily:1"))
        XCTAssertTrue(opened.isEmpty, "a skip record has no chat to open")
        XCTAssertEqual(model.editor?.draft.savedName, "daily")
        await waitUntil("check ran") { api.calls.contains("check:daily") }

        model.closeEditor()
        model.open(inboxRun(.blocked, session: "blocked:daily:2"))
        XCTAssertEqual(model.editor?.draft.savedName, "daily", "a blocked record opens the editor as well")

        model.closeEditor()
        model.open(inboxRun(.completed, session: "run-7"))
        XCTAssertEqual(opened, ["run-7"])
        XCTAssertNil(model.editor)
        XCTAssertFalse(AgentInboxRow.make(inboxRun(.skipped, session: "s")).opensChat)
        XCTAssertTrue(AgentInboxRow.make(inboxRun(.failed, session: "s")).opensChat)
    }

    func testARunOfAnUnknownAgentSaysSoInsteadOfOpeningAChat() {
        let model = AgentsViewModel(api: StubAgentsAPI())
        var notice: (String, Bool)?
        var opened = false
        model.onNotice = { notice = ($0, $1) }
        model.onOpenSession = { _ in opened = true }
        model.open(inboxRun(.blocked, session: "blocked:daily:2"))
        XCTAssertFalse(opened)
        XCTAssertEqual(notice?.1, true)
        XCTAssertNil(model.editor)
    }

    func testAFailedInboxReadKeepsTheRowsAndShowsTheError() async {
        let api = StubAgentsAPI()
        api.inbox = (0..<45).map { inboxRun(.completed, session: "run-\($0)") }
        let model = AgentsViewModel(api: api)
        model.loadInbox()
        await waitUntil("rows") { model.inbox.count == 45 }
        XCTAssertEqual(model.visibleInbox.count, 20)
        XCTAssertTrue(model.hasMoreInbox)
        model.showMoreInbox()
        model.showMoreInbox()
        XCTAssertEqual(model.visibleInbox.count, 45)
        XCTAssertFalse(model.hasMoreInbox)

        api.inboxError = APIError.serverError("down")
        model.loadInbox()
        await waitUntil("error") { model.inboxError != nil }
        XCTAssertEqual(model.inbox.count, 45)

        api.inboxError = nil
        model.selectInbox(filter: .problems)
        XCTAssertNil(model.inboxError)
        XCTAssertEqual(model.visibleInboxCount, AgentsViewModel.inboxPage)
    }

    // MARK: Trust

    func testTrustWaitsForSaveWhileTheFormDiffersFromTheFile() async throws {
        let api = StubAgentsAPI()
        api.agents = [AgentSummary(name: "daily", title: "Daily", description: "d", prompt: "do it", trust: .untrusted, trustDigest: "d1")]
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        let editor = try XCTUnwrap(model.editor)
        XCTAssertTrue(editor.needsTrust)
        XCTAssertFalse(editor.trustWaitsForSave)

        editor.draft.prompt = "something else entirely"
        XCTAssertTrue(editor.trustWaitsForSave, "the card would describe the form while the digest is the file's")
        editor.trustAgent()
        XCTAssertFalse(editor.isTrusting)
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("trust") })

        editor.draft.prompt = "do it"
        editor.trustAgent()
        await waitUntil("trusted") { api.calls.contains("trust:daily:d1") }
    }

    func testTheTrustCardStaysWhenTheDigestCannotBeRead() async throws {
        let api = StubAgentsAPI()
        api.saveTrust = .untrusted
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "do it", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try XCTUnwrap(model.editor)
        api.listError = APIError.serverError("list down")
        let saved = await editor.persist()
        XCTAssertTrue(saved)
        XCTAssertTrue(editor.needsTrust, "the card does not vanish with the digest")
        XCTAssertEqual(editor.failure?.kind, .trust)

        api.listError = nil
        api.agents = [AgentSummary(name: "daily", title: "Daily", description: "d", prompt: "do it", trust: .untrusted, trustDigest: "d9")]
        editor.trustAgent()
        await waitUntil("trusted with a fresh digest") { api.calls.contains("trust:daily:d9") }
        await waitUntil("failure cleared") { editor.failure == nil }
    }

    // MARK: Failures

    func testAFailureIsTitledByItsActionAndOnlyItsOwnSuccessClearsIt() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        let editor = try XCTUnwrap(model.editor)

        api.pauseError = APIError.serverError("no")
        editor.setPaused(true)
        await waitUntil("pause failure") { editor.failure?.kind == .pause }

        api.pauseError = nil
        let persisted = await editor.persist()
        XCTAssertTrue(persisted)
        XCTAssertEqual(editor.failure?.kind, .pause, "a save does not hide a failed pause")

        editor.setPaused(true)
        await waitUntil("pause cleared") { editor.failure == nil }

        api.pauseError = APIError.serverError("no")
        editor.setPaused(false)
        await waitUntil("failed again") { editor.failure != nil }
        editor.dismissFailure()
        XCTAssertNil(editor.failure)
    }

    // MARK: Refresh

    func testATestRunReloadsTheListAndTheEditorsRuns() async throws {
        let api = StubAgentsAPI()
        api.runs = [AgentRunInfo(sessionId: "session-1", agent: "daily", trigger: .test, startedAt: 1_000, status: .completed)]
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "do it", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try XCTUnwrap(model.editor)
        XCTAssertTrue(editor.runs.isEmpty)
        editor.testRun()
        await waitUntil("started") { api.calls.contains("run:daily:true") }
        await waitUntil("list reloaded") { api.calls.contains("list") }
        await waitUntil("runs read") { editor.runs.count == 1 && editor.latestTest != nil }
        XCTAssertNotNil(model.editor, "the editor stays open")
    }

    func testClosingTheEditorReloadsTheList() async {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        model.closeEditor()
        await waitUntil("reload") { api.calls.contains("list") }
        XCTAssertNil(model.editor)
    }

    // MARK: Runtime scope

    func testASwitchOfRuntimeClosesTheEditorButTheSameScopeKeepsIt() {
        let api = StubAgentsAPI()
        api.agents = [agent()]
        let model = AgentsViewModel(api: api)
        model.follow(scope: "chat|/a", triggersEditable: true)
        model.edit(api.agents[0])
        model.follow(scope: "chat|/a", triggersEditable: true)
        XCTAssertNotNil(model.editor)
        model.follow(scope: "code|/b", triggersEditable: false)
        XCTAssertNil(model.editor)
        XCTAssertFalse(model.triggersEditable)
    }

    // MARK: Pending edit and delete

    func testAMissingAgentEndsThePendingEditRequest() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var notices = 0
        model.onNotice = { _, _ in notices += 1 }
        model.apply(intent: .edit(name: "ghost"))
        await waitUntil("list answered") { notices == 1 }
        api.agents = [agent("ghost")]
        model.beginNew()
        model.load()
        await waitUntil("reloaded") { model.agents.count == 1 }
        XCTAssertNotNil(model.editor?.draft.isNew == true ? model.editor : nil, "the later list does not open the stale request over the current editor")
    }

    func testAFailedDeleteKeepsTheEditorAndASuccessfulOneClosesIt() async throws {
        let api = StubAgentsAPI()
        let daily = AgentSummary(name: "daily", title: "Daily", description: "d", prompt: "do it", source: "project")
        api.agents = [daily]
        let model = AgentsViewModel(api: api)
        model.edit(daily)
        api.deleteError = APIError.serverError("locked")
        model.performDelete(daily)
        await waitUntil("delete tried") { api.calls.contains("delete:project:daily") }
        await waitUntil("settled") { api.deleteError != nil && model.starting.isEmpty }
        XCTAssertNotNil(model.editor, "the edits are still there after a failed delete")

        api.deleteError = nil
        model.performDelete(daily)
        await waitUntil("editor closed") { model.editor == nil }
    }

}
