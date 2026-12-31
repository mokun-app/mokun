import XCTest
@testable import Mokun

@MainActor
final class StubAgentsAPI: AgentsAPI {
    var agents: [AgentSummary] = []
    var listError: Error?
    var runs: [AgentRunInfo] = []
    var inbox: [AgentInboxRun] = []
    var pauseError: Error?
    var inboxError: Error?
    var deleteError: Error?
    var saveError: Error?
    /// The trust the runtime reports for a saved file.
    var saveTrust: AgentTrust = .trusted
    var digest = AgentRunDigest(tools: [], steps: [], excerpt: nil)
    var serving = ModelServingSlotsInfo(locality: "remote", slots: nil)
    var thinking: ChatThinkingCapabilities?
    var draftResult: AgentDraftResult?
    var triggerSummary = "Every day at 08:00"
    /// The runtime's handle for a title (`suggestAgentName`); nil = the route is missing.
    var suggestion: (String) -> String? = { title in
        title.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).joined(separator: "-")
    }
    private(set) var suggestedTitles: [String] = []
    /// The runtime's answer about a typed handle.
    var handleCheck: (String) -> AgentHandleCheck = { AgentHandleCheck(name: $0) }
    /// A refusal the next saves answer with (`agent_changed`, `agent_exists`).
    var saveRefusal: AgentCodedError?
    private(set) var savedPreconditions: [AgentSavePrecondition] = []
    /// A start this runtime refuses as `wrong_runtime`.
    var startRefusal: AgentCodedError?
    private(set) var startedRequests: [AgentRunRequest] = []
    private(set) var calls: [String] = []
    private(set) var askIds: [String?] = []
    /// Held back until `release()`: a list read that is still in flight.
    var listGate: CheckedContinuation<Void, Never>?
    var holdNextList = false
    private(set) var runRequests: [(name: String, projectId: String?, extraText: String?)] = []
    private(set) var savedDefinitions: [[String: Any]] = []
    private(set) var savedScopes: [AgentScope] = []
    var editResult: AgentGrantEditResult?
    private(set) var editChanges: [[String: Any]] = []

    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult {
        editChanges.append(change.json)
        if let editResult { return editResult }
        let json = change.json
        if let rules = json["rules"] as? [String] { return .init(success: true, grants: grants + rules.filter { !grants.contains($0) }) }
        if let rule = json["rule"] as? String { return .init(success: true, grants: grants.filter { $0 != rule }) }
        return .init(success: false)
    }

    /// Where the form's writes went (`saveAgent` `projectId`), and the moves asked for.
    private(set) var savedHomes: [AgentHomeParam] = []
    private(set) var moves: [(name: String, from: AgentHomeLocation, to: AgentHomeLocation)] = []
    var moveRefusal: AgentCodedError?
    var moveTrust: AgentTrust = .trusted

    func saveAgentReportingTrust(
        scope: AgentScope, home: AgentHomeParam, definition: [String: Any], precondition: AgentSavePrecondition
    ) async throws -> AgentTrust {
        savedHomes.append(home)
        return try await saveAgentReportingTrust(scope: scope, definition: definition, precondition: precondition)
    }

    private(set) var everyProjectLists = 0

    func listAgentsOfEveryProject() async throws -> [AgentSummary] {
        everyProjectLists += 1
        return try await listAgents()
    }

    func moveAgent(name: String, from: AgentHomeLocation, to: AgentHomeLocation) async throws -> AgentTrust {
        moves.append((name, from, to))
        if let moveRefusal { throw moveRefusal }
        return moveTrust
    }

    func listAgents() async throws -> [AgentSummary] {
        calls.append("list")
        if let listError { throw listError }
        let snapshot = agents
        if holdNextList {
            holdNextList = false
            await withCheckedContinuation { listGate = $0 }
        }
        return snapshot
    }
    func checkAgent(name: String, projectId: String?) async throws -> AgentCheckResult {
        calls.append("check:\(name)")
        return AgentCheckResult(ok: true)
    }
    func trustAgent(name: String, projectId: String?, digest: String) async throws { calls.append("trust:\(name):\(digest)") }
    /// Held back until `saveGate` is resumed: a save that is still in flight.
    var saveGate: CheckedContinuation<Void, Never>?
    var holdNextSave = false

    func saveAgentReportingTrust(scope: AgentScope, definition: [String: Any], precondition: AgentSavePrecondition) async throws -> AgentTrust {
        savedPreconditions.append(precondition)
        if let saveRefusal { throw saveRefusal }
        try await saveAgent(scope: scope, definition: definition)
        return saveTrust
    }

    func suggestAgentName(title: String, handle: String?, projectId: String?) async throws -> AgentHandleCheck? {
        if let handle { return handleCheck(handle) }
        suggestedTitles.append(title)
        guard let name = suggestion(title) else { throw APIError.serverError("no route") }
        return AgentHandleCheck(name: name)
    }

    func start(_ request: AgentRunRequest) async throws -> String {
        startedRequests.append(request)
        if let startRefusal { throw startRefusal }
        return try await runAgent(name: request.name, test: request.test, projectId: request.projectId, extraText: request.extraText)
    }

    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {
        if holdNextSave {
            holdNextSave = false
            await withCheckedContinuation { saveGate = $0 }
        }
        if let saveError { throw saveError }
        calls.append("save")
        savedScopes.append(scope)
        savedDefinitions.append(definition)
    }
    func deleteAgent(scope: AgentScope, name: String) async throws {
        calls.append("delete:\(scope.rawValue):\(name)")
        if let deleteError { throw deleteError }
    }
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String {
        calls.append("run:\(name):\(test)")
        runRequests.append((name, projectId, extraText))
        return "session-1"
    }
    func listAgentRuns(name: String) async throws -> [AgentRunInfo] { runs }
    func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] {
        calls.append("inbox:\(filter.rawValue)")
        if let inboxError { throw inboxError }
        return inbox
    }
    func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {
        calls.append("pause:\(name):\(scope.rawValue):\(paused)")
        if let pauseError { throw pauseError }
    }
    func setAgentsPaused(_ paused: Bool) async throws { calls.append("pauseAll:\(paused)") }
    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {
        calls.append("grant:\(name):\(scope.rawValue):\(projectId ?? "-"):\(rule)")
    }
    func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo { serving }
    func thinkingCapabilities(provider: String?, model: String?) async throws -> ChatThinkingCapabilities {
        guard let thinking else { throw APIError.serverError("no levels") }
        return thinking
    }
    func runDigest(sessionId: String) async throws -> AgentRunDigest { digest }
    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {
        calls.append("answer:\(sessionId):\(allowed)")
        askIds.append(askId)
    }
    func endAgentRun(sessionId: String) async throws { calls.append("end:\(sessionId)") }
    func draftAgent(text: String) async throws -> AgentDraftResult? {
        calls.append("draft")
        return draftResult
    }
    func previewTrigger(_ trigger: AgentTrigger, count: Int) async throws -> AgentTriggerPreview {
        AgentTriggerPreview(valid: true, summary: triggerSummary)
    }
}

@MainActor
final class AgentsViewModelTests: XCTestCase {
    private func waiting(_ session: String = "s1", rule: String? = "Bash(git status)") -> AgentsStatus.Waiting {
        AgentsStatus.Waiting(sessionId: session, agent: "daily", title: "Daily", projectId: "p1", toolName: "Bash", reason: nil, rememberRule: rule)
    }

    private func makeAgent(_ name: String = "daily", source: String = "project", readOnly: Bool = false) -> AgentSummary {
        AgentSummary(name: name, title: name.capitalized, description: "d", prompt: "do it", source: source, readOnly: readOnly)
    }

    // MARK: List

    func testLoadFillsTheListAndFailureSetsTheError() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent()]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { model.agents.count == 1 }
        XCTAssertNil(model.loadError)

        api.listError = APIError.serverError("down")
        model.load()
        await waitUntil("error") { model.loadError != nil }
        XCTAssertEqual(model.agents.count, 1, "a failed reload keeps what was shown")
    }

    func testStatusChangeReloadsButTheFirstStatusOnlySeeds() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.applyStatus(AgentsStatus(waiting: [], nextRuns: [], keepAlive: false))
        XCTAssertFalse(api.calls.contains("list"))
        model.applyStatus(AgentsStatus(waiting: [waiting()], nextRuns: [], keepAlive: false))
        XCTAssertEqual(model.waiting.count, 1)
        await waitUntil("reload") { api.calls.contains("list") }
    }

    // MARK: Waiting for you

    func testAlwaysAllowAddsTheRuleThenAllowsTheAsk() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent()]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { !model.agents.isEmpty }
        model.answer(waiting(), .always)
        await waitUntil("answer") { api.calls.contains("answer:s1:true") }
        XCTAssertEqual(api.calls.filter { $0 != "list" }, ["grant:daily:project:p1:Bash(git status)", "answer:s1:true"])
        await waitUntil("idle") { model.answering.isEmpty }
    }

    func testTheEditorShowsTheOpenDryRunQuestionAndAnswersItThroughTheAgentsPage() async throws {
        let api = StubAgentsAPI()
        let agent = makeAgent()
        api.agents = [agent]
        let model = AgentsViewModel(api: api)
        model.edit(agent)
        let editor = try XCTUnwrap(model.editor)
        editor.dryRun = AgentDryRunResult(sessionId: "dry-1", status: .waiting, startedAt: 1, wouldDo: [], neededGrants: [])
        XCTAssertNil(editor.dryRunQuestion, "nothing waits yet")
        let ask = try JSONDecoder().decode(AgentsStatus.Waiting.self, from: Data("""
        {"sessionId":"dry-1","agent":"daily","title":"Daily","projectId":"p1","toolLabel":"Close an issue","askId":"c9","dryRun":{"argsSummary":"id: 4"}}
        """.utf8))
        let other = waiting("other")
        model.applyStatus(AgentsStatus(waiting: [other, ask], nextRuns: [], keepAlive: false))
        XCTAssertEqual(editor.dryRunQuestion?.askId, "c9", "the entry of this dry run's session, not another run's ask")
        editor.onAnswerWaiting?(ask, .skip)
        await waitUntil("skip") { api.calls.contains("answer:dry-1:false") }
        XCTAssertFalse(api.calls.contains("end:dry-1"))
        editor.dryRun?.status = .completed
        XCTAssertNil(editor.dryRunQuestion, "a finished dry run asks nothing")
    }

    func testAlwaysAllowWithoutARuleReportsAndDoesNotAnswer() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var notice: (String, Bool)?
        model.onNotice = { notice = ($0, $1) }
        XCTAssertFalse(model.canAlwaysAllow(waiting(rule: nil)))
        model.answer(waiting(rule: nil), .always)
        await waitUntil("notice") { notice != nil }
        XCTAssertEqual(notice?.1, true)
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("answer") })
    }

    func testOnlyThisTimeAllowsAndEndRunDeniesThenEnds() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.answer(waiting("a"), .once)
        await waitUntil("once") { api.calls == ["answer:a:true"] }
        await waitUntil("idle") { model.answering.isEmpty }
        model.answer(waiting("b"), .end)
        await waitUntil("end") { api.calls.contains("end:b") }
        XCTAssertEqual(api.calls, ["answer:a:true", "answer:b:false", "end:b"])
    }

    // MARK: Actions

    func testDeleteUsesTheAgentsScopeAndNeverForImports() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        let imported = makeAgent("x", source: "claude-user", readOnly: true)
        model.confirmDelete(imported)
        XCTAssertNil(model.deleteCandidate)
        let own = makeAgent("daily", source: "user")
        model.confirmDelete(own)
        XCTAssertEqual(model.deleteCandidate?.name, "daily")
        model.performDelete(own)
        await waitUntil("delete") { api.calls.contains("delete:user:daily") }
        XCTAssertNil(model.deleteCandidate)
    }

    func testRunNowOpensTheRunChat() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var opened: String?
        model.onOpenSession = { opened = $0 }
        model.runNow(makeAgent())
        await waitUntil("open") { opened != nil }
        XCTAssertEqual(opened, "session-1")
        XCTAssertTrue(api.calls.contains("run:daily:false"))
    }

    func testDescribeFieldAndChipOnlyPrefillTheEditor() {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.describeText = "  Summarize the inbox  "
        let trigger = AgentTrigger.schedule(AgentSchedule(every: .day, at: "08:00"))
        model.beginFromDescribeField(trigger: trigger)
        XCTAssertEqual(model.editor?.draft.prompt, "Summarize the inbox")
        XCTAssertEqual(model.editor?.draft.triggers, [trigger])
        XCTAssertEqual(model.describeText, "")
        XCTAssertTrue(model.editor?.draft.isNew == true)
    }

    func testOnlyTheCodeTabOffersPullRequestsAndBothKeepTheirTriggers() {
        let model = AgentsViewModel(api: StubAgentsAPI())
        let trigger = AgentTrigger.schedule(AgentSchedule(every: .day, at: "08:00"))
        model.beginNew(instruction: "x", trigger: trigger)
        XCTAssertEqual(model.editor?.offersPullRequests, false)
        model.closeEditor()
        model.hasHomes = false
        model.beginNew(instruction: "x", trigger: trigger)
        XCTAssertEqual(model.editor?.draft.triggers, [trigger])
        XCTAssertEqual(model.editor?.offersPullRequests, true)
    }

    // MARK: Editor

    func testHandleFollowsTheTitleUntilEdited() async {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.beginNew()
        let editor = try! XCTUnwrap(model.editor)
        editor.setTitle("Morning briefing", debounce: .zero)
        await waitUntil("handle") { editor.draft.name == "morning-briefing" }
        editor.setName("brief")
        editor.setTitle("Something else", debounce: .zero)
        try? await Task.sleep(for: .milliseconds(50))
        XCTAssertEqual(editor.draft.name, "brief")
    }

    func testSaveNeedsTitleInstructionsAndACompleteTrigger() async {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.beginNew()
        let editor = try! XCTUnwrap(model.editor)
        XCTAssertFalse(editor.canSave)
        editor.setTitle("Daily", debounce: .zero)
        await waitUntil("handle") { editor.draft.name == "daily" }
        XCTAssertEqual(editor.problem, .instruction)
        editor.draft.prompt = "Do the thing"
        XCTAssertNil(editor.problem)
        editor.addTrigger(.folder(AgentFolderTrigger(path: "")))
        XCTAssertEqual(editor.problem, .folderMissing)
        editor.replaceTrigger(at: 0, with: .folder(AgentFolderTrigger(path: "~/In")))
        XCTAssertTrue(editor.canSave)
    }

    func testTheRuntimesReasonBlocksATypedHandleButNotTheSavedAgent() async throws {
        let api = StubAgentsAPI()
        api.agents = [makeAgent("daily")]
        api.handleCheck = { AgentHandleCheck(name: "\($0)-2", valid: $0 != "daily", reason: "Taken. Try @\($0)-2.") }
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { !model.agents.isEmpty }
        model.beginNew(instruction: "x", title: "Watch")
        let editor = try XCTUnwrap(model.editor)
        editor.nameDebounce = .zero
        editor.setName("daily")
        await waitUntil("refused") { editor.problem == .name("Taken. Try @daily-2.") }
        editor.setName("other")
        XCTAssertNil(editor.problem, "the refusal was about the other handle")
        editor.adoptName("daily")
        await waitUntil("a proposed handle takes the free one") { editor.draft.name == "daily-2" }
        model.edit(api.agents[0])
        XCTAssertNil(model.editor?.problem)
    }

    func testSaveWritesTheDefinitionAndStaysInTheEditor() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "Do the thing", title: "Daily", trigger: .schedule(AgentSchedule(every: .weekday, at: "08:00")))
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try! XCTUnwrap(model.editor)
        editor.setGrant("Read", enabled: true)
        await waitUntil("grant") { editor.draft.grants == ["Read"] }
        editor.save()
        await waitUntil("saved") { editor.showsSaved }
        XCTAssertNotNil(model.editor, "Save stays in the editor")
        let saved = try! XCTUnwrap(api.savedDefinitions.first)
        XCTAssertEqual(saved["name"] as? String, "daily")
        XCTAssertEqual(saved["description"] as? String, "Daily")
        XCTAssertEqual(saved["grants"] as? [String], ["Read"])
        XCTAssertTrue(saved["model"] is NSNull, "no model chosen clears the key")
        XCTAssertNil(saved["notify"], "an untouched toggle keeps the runtime default")
        XCTAssertEqual((saved["triggers"] as? [[String: Any]])?.first?["every"] as? String, "weekday")
    }

    func testTestRunSavesFirstThenOpensTheRunChat() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var opened: String?
        model.onOpenSession = { opened = $0 }
        model.beginNew(instruction: "Do the thing", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        model.editor?.testRun()
        await waitUntil("open") { opened != nil }
        XCTAssertEqual(api.calls.filter { $0 != "list" }, ["save", "run:daily:true"])
        XCTAssertNotNil(model.editor, "a test run keeps the editor")
        XCTAssertEqual(model.editor?.draft.savedName, "daily")
    }

    func testModelWarningFollowsTheServingLookup() async {
        let api = StubAgentsAPI()
        api.serving = ModelServingSlotsInfo(locality: "local", slots: 1, warn: true, gated: true)
        let model = AgentsViewModel(api: api)
        model.beginNew()
        let editor = try! XCTUnwrap(model.editor)
        XCTAssertFalse(editor.modelWarning)
        XCTAssertFalse(editor.modelGated)
        editor.selectModel(AgentModelRef(provider: "lmstudio", id: "qwen"))
        await waitUntil("warning") { editor.modelWarning }
        XCTAssertTrue(editor.modelGated, "the runtime's verdict, shown as the one line in the model field")
        api.serving = ModelServingSlotsInfo(locality: "local", slots: 1)
        editor.selectModel(AgentModelRef(provider: "lmstudio", id: "other"))
        await waitUntil("verdict gone") { !editor.modelWarning }
        XCTAssertFalse(editor.modelGated, "a single slot alone is not a warning: the client does not decide it")
        editor.selectModel(nil)
        XCTAssertFalse(editor.modelWarning)
    }

    func testThinkingLevelIsWrittenOrRemovedAndAModelChangeResetsIt() async {
        let api = StubAgentsAPI()
        api.thinking = ChatThinkingCapabilities(
            controllable: true,
            levels: [ChatThinkingLevel(id: "auto", label: "Auto"), ChatThinkingLevel(id: "high", label: "High")],
            defaultLevelId: "auto",
            helpText: ""
        )
        let model = AgentsViewModel(api: api)
        model.beginNew()
        let editor = try! XCTUnwrap(model.editor)
        XCTAssertNil(editor.draft.definition()["thinking"] as? String)
        XCTAssertTrue(editor.draft.definition()["thinking"] is NSNull)

        editor.selectModel(AgentModelRef(provider: "lmstudio", id: "qwen"))
        await waitUntil("levels") { editor.thinkingCapabilities?.levels.count == 2 }
        editor.selectThinking("high")
        XCTAssertEqual(editor.draft.definition()["thinking"] as? String, "high")

        editor.selectModel(AgentModelRef(provider: "lmstudio", id: "other"))
        XCTAssertNil(editor.draft.thinking, "a level belongs to the model it was picked for")

        api.thinking = nil
        editor.selectModel(nil)
        await waitUntil("no levels") { editor.thinkingCapabilities == nil }
    }

    func testAnEditedAgentCarriesItsThinkingLevel() throws {
        let json = #"{"name":"deep","description":"d","prompt":"p","thinking":"high","triggers":[],"grants":[],"paused":false,"waiting":false,"doneTriggers":[],"session":"new","mode":"agent","deliver":[],"diagnostics":[],"notifyMode":"always"}"#
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data(json.utf8))
        XCTAssertEqual(agent.thinking, "high")
        XCTAssertEqual(AgentDraft(editing: agent).thinking, "high")
    }

    func testTestRunToolsAreOfferedNotChecked() async {
        let api = StubAgentsAPI()
        var agent = makeAgent("daily")
        agent.grants = ["Write", "Read"]
        api.agents = [agent]
        api.digest = AgentRunDigest(tools: ["Read", "Grep"], steps: [.init(id: 0, title: "Read file", failed: false)], excerpt: "Done.")
        api.runs = [
            AgentRunInfo(sessionId: "t1", agent: "daily", trigger: .test, startedAt: 2, status: .completed),
            AgentRunInfo(sessionId: "m1", agent: "daily", trigger: .manual, startedAt: 1, status: .completed)
        ]
        let model = AgentsViewModel(api: api)
        model.edit(agent)
        let editor = try! XCTUnwrap(model.editor)
        await waitUntil("tools") { !editor.suggestedTools.isEmpty }
        XCTAssertEqual(editor.testRunSuggestions, ["Grep"], "a tool no grant holds is offered, never checked for the user")
        XCTAssertEqual(editor.draft.grants, ["Write", "Read"])
        XCTAssertEqual(editor.latestTest?.sessionId, "t1")
        XCTAssertEqual(editor.latestTest?.digest.steps.count, 1)
        editor.allow(["Grep"])
        await waitUntil("allowed") { editor.draft.grants.contains("Grep") }
        editor.setGrant("Write", enabled: false)
        await waitUntil("removed") { !editor.draft.grants.contains("Write") }
        XCTAssertEqual(editor.draft.grants, ["Read", "Grep"])
    }

    // MARK: Describe -> draft

    private func draft() -> AgentDraftResult {
        AgentDraftResult(
            title: "Morning papers", name: "morning-papers", prompt: "Summarise the new papers.",
            triggers: [.schedule(AgentSchedule(every: .day, at: "08:00"))], grants: ["WebSearch"]
        )
    }

    func testContinueShowsAConfirmCardWithTheRuntimesWording() async {
        let api = StubAgentsAPI()
        api.draftResult = draft()
        let model = AgentsViewModel(api: api)
        model.describeText = "Every morning, summarise new papers"
        model.continueFromDescribeField()
        await waitUntil("confirm") { if case .confirm = model.draftPhase { return true } else { return false } }
        guard case .confirm(let confirm) = model.draftPhase else { return XCTFail("expected a confirm card") }
        XCTAssertEqual(confirm.when, ["Every day at 08:00"])
        XCTAssertEqual(confirm.handle, "morning-papers")
        XCTAssertNil(model.editor, "nothing opens or saves before the user chooses")
        model.editDraft()
        XCTAssertEqual(model.editor?.draft.prompt, "Summarise the new papers.")
        XCTAssertEqual(model.editor?.draft.grants, ["WebSearch"])
    }

    func testCreateSavesTheConfirmedDraft() async {
        let api = StubAgentsAPI()
        api.draftResult = draft()
        let model = AgentsViewModel(api: api)
        model.describeText = "Every morning, summarise new papers"
        model.continueFromDescribeField()
        await waitUntil("confirm") { if case .confirm = model.draftPhase { return true } else { return false } }
        model.createDraft()
        await waitUntil("save") { api.calls.contains("save") }
        XCTAssertEqual(api.savedDefinitions.first?["name"] as? String, "morning-papers")
    }

    func testAFailedDraftFallsBackToThePlainPrefillSilently() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.describeText = "Check my inbox"
        model.continueFromDescribeField()
        await waitUntil("editor") { model.editor != nil }
        XCTAssertEqual(model.editor?.draft.prompt, "Check my inbox")
        if case .idle = model.draftPhase {} else { XCTFail("the card is gone") }
    }

    // MARK: Permission editor and dry run

    func testPermissionChoicesGoToTheRuntimeAndMarkNothingAsSavedUntilSave() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "x", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try! XCTUnwrap(model.editor)
        api.editResult = AgentGrantEditResult(success: true, grants: ["Read(//Users/me/Docs/**)", "Edit(//Users/me/Docs/**)"])
        let folder = await editor.edit(.folder(path: "/Users/me/Docs", level: .readWrite))
        XCTAssertTrue(folder)
        XCTAssertEqual(editor.draft.grants, ["Read(//Users/me/Docs/**)", "Edit(//Users/me/Docs/**)"], "the runtime's answer is the new grants")
        api.editResult = AgentGrantEditResult(success: false)
        let refused = await editor.edit(.domain(kind: .fetch, text: "not a site", on: true))
        XCTAssertFalse(refused)
        XCTAssertEqual(editor.draft.grants.count, 2, "a refused change changes nothing")
        XCTAssertEqual(api.editChanges.map { $0["kind"] as? String }, ["folder", "domain"])
        XCTAssertEqual(api.editChanges.last?["host"] as? String, "not a site", "the typed text goes to the runtime as it is")
        XCTAssertFalse(api.calls.contains("save"))
    }

    func testADryRunListsWhatWouldChangeAndAllowAllMergesTheNeededRulesUnsaved() async {
        let api = StubAgentsAPI()
        var agent = makeAgent("daily")
        agent.grants = ["WebSearch"]
        api.agents = [agent]
        var run = AgentRunInfo(sessionId: "session-1", agent: "daily", trigger: .test, startedAt: 1_000, status: .completed)
        run.dryRun = true
        run.wouldDo = [AgentWouldDo(tool: "workspace_delete", label: "Delete report.pdf", access: .delete, rule: "Delete(//Users/me/Docs/**)", argsSummary: "/Users/me/Docs/report.pdf")]
        run.neededGrants = ["Delete(//Users/me/Docs/**)", "WebSearch"]
        api.runs = [run]
        let model = AgentsViewModel(api: api)
        model.edit(agent)
        let editor = try! XCTUnwrap(model.editor)
        editor.startDryRun()
        await waitUntil("dry run finished") { api.calls.contains("run:daily:true") && editor.dryRun?.isFinished == true && !editor.isDryRunning }
        XCTAssertEqual(editor.dryRun?.wouldDo.first?.access, .delete)
        XCTAssertEqual(editor.dryRunMissing, ["Delete(//Users/me/Docs/**)"], "a rule the agent already holds is not asked for again")
        XCTAssertEqual(api.calls.filter { $0 == "run:daily:true" }.count, 1)
        editor.reviewNeeded()
        XCTAssertEqual(editor.permissions.proposed, ["Delete(//Users/me/Docs/**)"])
        XCTAssertEqual(editor.draft.grants, ["WebSearch"], "Review changes nothing by itself")
        editor.allowAllNeeded()
        await waitUntil("merged") { editor.draft.grants.count == 2 }
        XCTAssertEqual(editor.draft.grants, ["WebSearch", "Delete(//Users/me/Docs/**)"])
        XCTAssertTrue(editor.dryRunMissing.isEmpty)
    }

    func testTheEditorAndItsDryRunSurviveThePageGoingAway() async throws {
        let api = StubAgentsAPI()
        let agent = makeAgent("daily")
        api.agents = [agent]
        var live = AgentRunInfo(sessionId: "session-1", agent: "daily", trigger: .test, startedAt: 1_000, status: .running)
        live.dryRun = true
        api.runs = [live]
        api.digest = AgentRunDigest(tools: ["WebSearch"], steps: [.init(id: 0, title: "Searched the web", failed: false)], excerpt: nil)
        let model = AgentsViewModel(api: api)
        model.edit(agent)
        let editor = try XCTUnwrap(model.editor)
        editor.startDryRun()
        await waitUntil("steps shown while running") { editor.dryRunSteps.count == 1 && editor.dryRun?.status == .running }

        model.suspendPageReads()
        XCTAssertTrue(model.editor === editor, "leaving the page keeps the editor")
        XCTAssertTrue(editor.isDryRunning, "and the dry run keeps being followed")

        let done = AgentRunInfo(sessionId: "session-1", agent: "daily", trigger: .test, startedAt: 1_000, status: .completed)
        api.runs = [done]
        await waitUntil("result lands while away") { editor.dryRun?.isFinished == true }

        model.apply(intent: .edit(name: "Daily"))
        XCTAssertTrue(model.editor === editor, "back from the run chat the same editor is there, dry run included")
    }

    func testTheRunBannerNamesADryRunByItsOrigin() {
        var origin = SessionRunOrigin(agent: "daily", trigger: "test", scheduledFor: nil, dryRun: true)
        XCTAssertEqual(AgentRunBanner.make(origin: origin, title: "Daily briefing"), AgentRunBanner(kind: .dryRun, agent: "daily", title: "Daily briefing"))
        origin.dryRun = nil
        XCTAssertEqual(AgentRunBanner.make(origin: origin, title: nil), AgentRunBanner(kind: .testRun, agent: "daily", title: "@daily"), "no claim of 'nothing changed' for a real test run")
        let scheduled = SessionRunOrigin(agent: "daily", trigger: "schedule", scheduledFor: nil)
        XCTAssertNil(AgentRunBanner.make(origin: scheduled, title: nil))
        XCTAssertNil(AgentRunBanner.make(origin: nil, title: nil))
    }

    func testRunNowStartsAManualRunOfTheSavedAgentOnly() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "x", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        model.editor?.runNow()
        try? await Task.sleep(for: .milliseconds(50))
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("run:") }, "an unsaved agent has nothing to run")
        model.edit(makeAgent("daily"))
        var opened: String?
        model.editor?.onOpenSession = { opened = $0 }
        model.editor?.runNow()
        await waitUntil("run") { opened != nil }
        XCTAssertTrue(api.calls.contains("run:daily:false"))
    }

    func testMoreOnTheDescribeCardOpensTheTriggerSheet() {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.beginFromDescribeField(opensTriggerSheet: true)
        XCTAssertEqual(model.editor?.opensTriggerSheet, true)
    }

    func testImportedAgentIsReadOnlyAndCopiesIntoTheProject() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        let imported = makeAgent("helper", source: "claude-user", readOnly: true)
        model.edit(imported)
        let editor = try! XCTUnwrap(model.editor)
        XCTAssertTrue(editor.isReadOnly)
        XCTAssertFalse(editor.canSave)
        editor.copyToMokun()
        await waitUntil("copied") { model.editor == nil }
        XCTAssertEqual(api.savedScopes, [.project])
        XCTAssertEqual(api.savedDefinitions.first?["name"] as? String, "helper")
    }

    // MARK: Results and pause

    func testStatusPushLoadsTheInboxAndUnreadFollows() async {
        let api = StubAgentsAPI()
        api.inbox = [AgentInboxRun(sessionId: "r1", agent: "daily", title: "Daily", startedAt: 1_700_000_000_000, unread: true)]
        let model = AgentsViewModel(api: api)
        model.applyStatus(AgentsStatus(waiting: [], unreadCount: 0, nextRuns: [], keepAlive: false))
        model.applyStatus(AgentsStatus(waiting: [], unreadCount: 1, nextRuns: [], keepAlive: false))
        XCTAssertEqual(model.unreadCount, 1)
        await waitUntil("inbox") { model.inbox.count == 1 }
        XCTAssertTrue(api.calls.contains("inbox:all"))
    }

    func testFilterChangeAsksTheRuntimeForThatFilter() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.selectInbox(filter: .problems)
        await waitUntil("filtered") { api.calls.contains("inbox:problems") }
        XCTAssertEqual(model.inboxFilter, .problems)
    }

    func testOpeningAResultOpensItsRunChat() {
        let model = AgentsViewModel(api: StubAgentsAPI())
        var opened: String?
        model.onOpenSession = { opened = $0 }
        model.open(AgentInboxRun(sessionId: "r9", agent: "daily", title: "Daily", startedAt: 1))
        XCTAssertEqual(opened, "r9")
    }

    func testPausingAnAgentFlipsTheRowAtOnceAndRollsBackOnFailure() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent()]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("list") { !model.agents.isEmpty }
        model.setPaused(model.agents[0], true)
        XCTAssertTrue(model.agents[0].paused)
        await waitUntil("pause call") { api.calls.contains("pause:daily:project:true") }

        struct Boom: Error {}
        api.pauseError = Boom()
        var notice: (String, Bool)?
        model.onNotice = { notice = ($0, $1) }
        await waitUntil("settled") { model.pausing.isEmpty }
        model.setPaused(model.agents[0], false)
        await waitUntil("rolled back") { notice != nil }
        XCTAssertTrue(model.agents[0].paused, "the failed resume leaves the agent paused")
        XCTAssertEqual(notice?.1, true)
    }

    func testPauseAllCallsTheGlobalRouteAndImportsCannotBePaused() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.setAllPaused(true)
        XCTAssertTrue(model.allPaused)
        await waitUntil("global") { api.calls.contains("pauseAll:true") }
        model.setPaused(makeAgent("helper", source: "claude-user", readOnly: true), true)
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("pause:") })
    }

    func testEditorShowsRunHistoryAndKeepsTestRunTools() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent()]
        api.runs = [
            AgentRunInfo(sessionId: "new", agent: "daily", trigger: .schedule, startedAt: 2_000, status: .completed, endedAt: 12_000),
            AgentRunInfo(sessionId: "old", agent: "daily", trigger: .test, startedAt: 1_000, status: .failed, endedAt: 1_500)
        ]
        api.digest = AgentRunDigest(tools: ["Read"], steps: [], excerpt: nil)
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        let editor = try! XCTUnwrap(model.editor)
        await waitUntil("runs") { editor.latestTest != nil }
        XCTAssertEqual(editor.latestRun?.id, "new")
        XCTAssertEqual(editor.latestRun?.duration, "10s")
        XCTAssertEqual(editor.earlierRuns.map(\.id), ["old"])
        XCTAssertEqual(editor.latestRunToolLabels, ["Read"])
        XCTAssertEqual(editor.latestTest?.sessionId, "old")
    }

    func testEditorNotifyDefaultIsTheRuntimesAfterTheFirstSave() async {
        let api = StubAgentsAPI()
        api.agents = [AgentSummary(name: "brief", title: "Brief", notifyMode: "when_result")]
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "Do it", title: "Brief", trigger: .schedule(AgentSchedule(every: .day, at: "08:00")))
        let editor = try! XCTUnwrap(model.editor)
        await waitUntil("handle") { editor.draft.name == "brief" }
        XCTAssertTrue(editor.notifyDefaultPending, "the client does not guess the default of a new agent")
        editor.save()
        await waitUntil("saved") { editor.showsSaved && editor.draft.runtimeNotifyMode != nil }
        XCTAssertEqual(editor.effectiveNotifyMode, .whenResult)
        XCTAssertFalse(editor.notifyDefaultPending)
        XCTAssertNil(api.savedDefinitions[0]["notify"], "nothing is written for a mode nobody chose")
    }

    func testEditorNotifyChoiceIsWritten() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "Do it", title: "Brief", trigger: .schedule(AgentSchedule(every: .day, at: "08:00")))
        let editor = try! XCTUnwrap(model.editor)
        await waitUntil("handle") { editor.draft.name == "brief" }
        editor.setNotifyMode(.never)
        editor.save()
        await waitUntil("saved") { !api.savedDefinitions.isEmpty }
        XCTAssertEqual((api.savedDefinitions[0]["notify"] as? [String: String])?["mode"], "never")
    }
    // MARK: Round 3

    func testAnswersCarryTheAskTheyWereShownFor() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var item = waiting("a")
        item.askId = "call-7"
        model.answer(item, .once)
        await waitUntil("answer") { api.calls == ["answer:a:true"] }
        XCTAssertEqual(api.askIds, ["call-7"])
    }

    func testAlwaysAllowFailsInsteadOfGuessingAScopeWhenTheAgentIsNotListed() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        var notice: (String, Bool)?
        model.onNotice = { notice = ($0, $1) }
        model.answer(waiting(), .always)
        await waitUntil("notice") { notice != nil }
        XCTAssertEqual(notice?.1, true)
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("grant") || $0.hasPrefix("answer") })
    }

    func testAPauseDuringALoadWinsOverTheOlderListRead() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent("daily")]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { model.agents.count == 1 }
        api.holdNextList = true
        model.load()
        await waitUntil("held") { api.listGate != nil }
        model.setPaused(model.agents[0], true)
        XCTAssertTrue(model.agents[0].paused)
        api.listGate?.resume()
        await waitUntil("pause settled") { model.pausing.isEmpty }
        XCTAssertTrue(model.agents[0].paused, "the older read must not flip the switch back")
    }

    func testAChatIntentAsksBeforeReplacingAnEditorWithUnsavedChanges() async {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.beginNew(instruction: "Half-written", title: "Draft")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let before = model.editor
        model.apply(intent: .new(AgentDraftSeed(title: "Other", instruction: "x", tools: [])))
        XCTAssertNotNil(model.pendingIntent)
        XCTAssertTrue(model.editor === before, "nothing is replaced before the person decides")
        model.dismissPendingIntent()
        XCTAssertTrue(model.editor === before)

        model.apply(intent: .new(AgentDraftSeed(title: "Other", instruction: "x", tools: [])))
        model.confirmPendingIntent()
        XCTAssertNil(model.pendingIntent)
        XCTAssertEqual(model.editor?.draft.title, "Other")
    }

    func testAnUntouchedEditorIsReplacedWithoutAsking() async {
        let api = StubAgentsAPI()
        api.agents = [makeAgent("daily")]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { !model.agents.isEmpty }
        model.edit(api.agents[0])
        XCTAssertEqual(model.editor?.hasUnsavedChanges, false)
        model.apply(intent: .new(AgentDraftSeed(title: "Other", instruction: "x", tools: [])))
        XCTAssertNil(model.pendingIntent)
        XCTAssertEqual(model.editor?.draft.title, "Other")
    }

    func testSavingTwiceInARowWritesOnce() async {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "Do the thing", title: "Daily")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try! XCTUnwrap(model.editor)
        editor.save()
        XCTAssertTrue(editor.isSaving, "the flag is set before the task runs")
        editor.save()
        await waitUntil("saved") { editor.showsSaved }
        XCTAssertEqual(api.calls.filter { $0 == "save" }.count, 1)
    }

    func testTrustingEchoesTheDigestAndNeverHappensOnItsOwn() async {
        let api = StubAgentsAPI()
        let agent = AgentSummary(
            name: "daily", title: "Daily", prompt: "go", source: "project", grants: ["Bash(npm test:*)"],
            trust: .changed, trustDigest: "d1"
        )
        api.agents = [agent]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("agents") { !model.agents.isEmpty }
        model.edit(model.agents[0])
        let editor = try! XCTUnwrap(model.editor)
        XCTAssertTrue(editor.needsTrust)
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("trust") })
        XCTAssertTrue(editor.trustRequest.changedSinceTrusted)
        editor.trustAgent()
        await waitUntil("trusted") { api.calls.contains("trust:daily:d1") }
        await waitUntil("flag") { !editor.needsTrust }
    }

    func testAnAgentWithoutTrustFieldsCountsAsTrusted() throws {
        let json = Data(#"{"name":"a","title":"A","source":"project","triggers":[],"grants":[]}"#.utf8)
        let agent = try JSONDecoder().decode(AgentSummary.self, from: json)
        XCTAssertEqual(agent.trust, .trusted)
        XCTAssertNil(agent.trustDigest)
    }

    func testUnknownStatusesTriggersAndOriginsAreKeptNotDropped() throws {
        let json = Data(#"""
        {"name":"a","title":"A","source":"project","grants":[],
         "triggers":[{"kind":"webhook","url":"x"},{"kind":"schedule","every":"day","at":"08:00"}],
         "lastRun":{"sessionId":"s","status":"paused-by-vendor","startedAt":1}}
        """#.utf8)
        let agent = try JSONDecoder().decode(AgentSummary.self, from: json)
        XCTAssertEqual(agent.triggers.count, 2)
        XCTAssertFalse(agent.triggers[0].isEditable)
        XCTAssertEqual(agent.lastRun?.status, .unknown)
        let run = try JSONDecoder().decode(
            AgentInboxRun.self,
            from: Data(#"{"sessionId":"s","agent":"a","trigger":"carrier-pigeon","status":"teleported","startedAt":1}"#.utf8)
        )
        XCTAssertEqual(run.trigger, .unknown)
        XCTAssertEqual(run.status, .unknown)
        XCTAssertEqual(AgentStatusPill.make(for: run), .other)
    }

    func testAFailedPostRestoresTheDraftOnlyIntoAnEmptyComposer() {
        func chip(_ label: String) -> PendingAttachment {
            var attachment = PendingAttachment(sourcePath: "/x/\(label)", thumbnail: nil, label: label, kind: .document)
            attachment.ipcId = label
            return attachment
        }
        let saved = chip("saved"), later = chip("later")
        let empty = ChatInputDraftBuilder.restoredComposer(savedText: "@daily go", currentText: "  ", savedAttachments: [saved], currentAttachments: [])
        XCTAssertEqual(empty.text, "@daily go")
        XCTAssertEqual(empty.attachments.map(\.label), ["saved"])
        let busy = ChatInputDraftBuilder.restoredComposer(savedText: "@daily go", currentText: "new thought", savedAttachments: [saved], currentAttachments: [later])
        XCTAssertEqual(busy.text, "@daily go\nnew thought", "newer input is never overwritten")
        XCTAssertEqual(busy.attachments.map(\.label), ["saved", "later"])
    }
}
