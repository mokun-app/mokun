import XCTest
@testable import Mokun

/// The editor and the agent rows act on what the runtime says (`hasChat`, `didNotRun`, `scriptGranted`, `suggestAgentName`,
/// the save preconditions, `wrong_runtime`, a dry run of the form) and decide nothing of their own.
@MainActor
final class AgentRuntimeFactsTests: XCTestCase {
    private func saved(_ name: String = "daily", digest: String? = "d1") -> AgentSummary {
        AgentSummary(name: name, title: name.capitalized, description: "d", prompt: "do it", source: "project", trustDigest: digest)
    }

    private func openEditor(_ api: StubAgentsAPI) throws -> AgentEditorModel {
        api.agents = [saved()]
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        return try XCTUnwrap(model.editor)
    }

    // MARK: hasChat

    func testHasChatComesFromTheWireAndTheStatusIsOnlyTheFallback() throws {
        func run(_ extra: String) throws -> AgentInboxRun {
            let json = #"{"sessionId":"s","agent":"a","trigger":"schedule","status":"completed","startedAt":1\#(extra)}"#
            return try JSONDecoder().decode(AgentInboxRun.self, from: Data(json.utf8))
        }
        XCTAssertFalse(try run(#","hasChat":false"#).opensChat)
        XCTAssertTrue(try run(#","hasChat":true"#).opensChat)
        XCTAssertTrue(try run("").opensChat, "an older runtime: a completed run has a chat")
        let skipped = AgentInboxRun(sessionId: "s", agent: "a", title: "A", status: .skipped, startedAt: 1)
        XCTAssertFalse(skipped.opensChat)
        let chatBehindSkip = AgentInboxRun(sessionId: "s", agent: "a", title: "A", status: .skipped, startedAt: 1, hasChat: true)
        XCTAssertTrue(chatBehindSkip.opensChat, "the fact wins over the inference")
        XCTAssertFalse(AgentInboxRow.make(AgentInboxRun(sessionId: "s", agent: "a", title: "A", status: .completed, startedAt: 1, hasChat: false)).opensChat)
        let info = try JSONDecoder().decode(AgentRunInfo.self, from: Data(#"{"sessionId":"s","agent":"a","trigger":"schedule","startedAt":1,"status":"blocked","hasChat":false}"#.utf8))
        XCTAssertEqual(AgentRunHistoryRow.make(info).opensChat, false)
    }

    // MARK: didNotRun

    func testTheDidNotRunLineWordsTheCodeAndNeverTheRawSubject() {
        let at = Date().timeIntervalSince1970 * 1000
        func text(_ code: String, _ subject: String? = nil) -> String {
            AgentDidNotRunLine.make(AgentDidNotRun(code: code, subject: subject, at: at)).text
        }
        XCTAssertTrue(text("missed").contains(AgentDiagnosticText.sentence(AgentDiagnostic(code: "missed"))))
        XCTAssertTrue(text("start_failed").contains(AgentDiagnosticText.sentence(AgentDiagnostic(code: "start_failed"))))
        XCTAssertNotEqual(AgentDiagnosticText.sentence(AgentDiagnostic(code: "missed")), AgentDiagnosticText.sentence(AgentDiagnostic(code: "nothing_known")))
        let unknown = text("something_new", "secret-subject")
        XCTAssertFalse(unknown.contains("something_new") || unknown.contains("secret-subject"), "an unknown code reads as the generic sentence")
        XCTAssertTrue(text("model_unreachable", "qwen").contains("qwen"), "the existing wording of that code names its subject")
        XCTAssertTrue(text("agent_busy", "x").contains(AgentDiagnosticText.sentence(AgentDiagnostic(code: "agent_busy"))))
    }

    func testPendingWinsOverDidNotRunOnRowsAndInTheEditor() {
        let api = StubAgentsAPI()
        var agent = saved()
        agent.didNotRun = AgentDidNotRun(code: "missed", subject: nil, at: 1_700_000_000_000)
        api.agents = [agent]
        let model = AgentsViewModel(api: api)
        XCTAssertNotNil(model.didNotRunLine(for: agent), "a listing row carries the fact")

        let pending = AgentPending(kind: "schedule", dueSince: "2026-11-13T08:00:00Z", scheduledFor: nil, fileCount: nil, attempts: 1, nextAttemptAt: "2026-11-13T08:07:00Z", reason: nil)
        model.applyStatus(AgentsStatus(waiting: [], nextRuns: [], agents: [
            AgentsStatus.Entry(name: "daily", title: "Daily", projectId: "", pending: [pending], didNotRun: agent.didNotRun)
        ], keepAlive: false))
        XCTAssertNil(model.didNotRunLine(for: agent), "pending wins")
        XCTAssertEqual(model.pendingLines(for: agent).count, 1)

        model.edit(agent)
        let editor = model.editor
        XCTAssertNil(editor?.didNotRunLine)
        XCTAssertEqual(editor?.pendingLines.count, 1)
        model.applyStatus(AgentsStatus(waiting: [], nextRuns: [], agents: [
            AgentsStatus.Entry(name: "daily", title: "Daily", projectId: "", notifyMode: "never", didNotRun: agent.didNotRun)
        ], keepAlive: false))
        XCTAssertNotNil(editor?.didNotRunLine, "no pending line left, so the fact shows")
        XCTAssertEqual(editor?.draft.runtimeNotifyMode, .never, "the status entry carries the effective mode")
        model.applyStatus(AgentsStatus(waiting: [], nextRuns: [], agents: [
            AgentsStatus.Entry(name: "daily", title: "Daily", projectId: "")
        ], keepAlive: false))
        XCTAssertNil(editor?.didNotRunLine, "a later run clears it")
        XCTAssertNil(model.didNotRunLine(for: agent), "the fresher status entry outranks the stale listing row")
    }

    // MARK: Handle

    func testTheHandleFollowsTheRuntimesSuggestionUntilTheUserTypesOne() async throws {
        let api = StubAgentsAPI()
        api.suggestion = { "h-" + $0.lowercased() }
        let editor = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        editor.nameDebounce = .milliseconds(20)
        editor.setTitle("A")
        editor.setTitle("Ab")
        editor.setTitle("Abc")
        await waitUntil("handle") { editor.draft.name == "h-abc" }
        XCTAssertEqual(api.suggestedTitles, ["Abc"], "typing is debounced into one ask")

        api.suggestion = { _ in nil }
        editor.setTitle("Abcd")
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(editor.draft.name, "h-abc", "a failed ask keeps the last answer")

        api.suggestion = { "h-" + $0.lowercased() }
        editor.setName("mine")
        editor.setTitle("Other")
        try await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(editor.draft.name, "mine", "a handle typed by hand is not replaced")

        let blank = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        blank.setTitle("x", debounce: .zero)
        await waitUntil("x") { blank.draft.name == "h-x" }
        blank.setTitle("  ")
        XCTAssertEqual(blank.draft.name, "")
    }

    // MARK: Save preconditions

    func testANewAgentCreatesAndAnExistingOneSendsTheDigestItLoaded() async throws {
        let api = StubAgentsAPI()
        let fresh = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        fresh.setTitle("Daily", debounce: .zero)
        fresh.draft.prompt = "do it"
        await waitUntil("handle") { fresh.draft.name == "daily" }
        fresh.save()
        await waitUntil("saved") { fresh.showsSaved }
        XCTAssertEqual(api.savedPreconditions, [.create])

        let editor = try openEditor(api)
        editor.draft.prompt = "changed"
        editor.save()
        await waitUntil("saved") { editor.showsSaved }
        XCTAssertEqual(api.savedPreconditions.last, .unchangedSince(digest: "d1"))

        api.agents = [saved(digest: "d2")]
        editor.draft.prompt = "again"
        editor.save()
        await waitUntil("saved twice") { editor.showsSaved }
        XCTAssertEqual(api.savedPreconditions.last, .unchangedSince(digest: "d1"))
        editor.draft.prompt = "third"
        editor.save()
        await waitUntil("saved three times") { api.savedPreconditions.count == 4 && editor.showsSaved }
        XCTAssertEqual(api.savedPreconditions.last, .unchangedSince(digest: "d2"), "the digest of the file just written is what the next save expects")
    }

    func testATakenHandleIsShownOnTheHandleAndAsksForAnother() async throws {
        let api = StubAgentsAPI()
        let editor = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        editor.setTitle("Daily", debounce: .zero)
        editor.draft.prompt = "do it"
        await waitUntil("handle") { editor.draft.name == "daily" }
        api.saveRefusal = AgentCodedError(code: AgentCodedError.agentExists, message: "exists")
        api.suggestion = { _ in "daily-2" }
        editor.save()
        await waitUntil("taken") { editor.handleTaken || editor.draft.name == "daily-2" }
        await waitUntil("another handle") { editor.draft.name == "daily-2" }
        XCTAssertFalse(editor.handleTaken, "the new suggestion is a different handle")
        XCTAssertNil(editor.failure, "the handle field says it, not a failure card")
        XCTAssertEqual(api.suggestedTitles.count, 2, "the runtime was asked again")

        api.suggestion = { _ in nil }
        editor.setName("typed")
        api.saveRefusal = AgentCodedError(code: AgentCodedError.agentExists, message: "exists")
        editor.save()
        await waitUntil("taken again") { editor.handleTaken }
        XCTAssertEqual(editor.problem, .name(.taken))
        XCTAssertFalse(editor.canSave)
        editor.setName("typed-2")
        XCTAssertFalse(editor.handleTaken)
    }

    func testAChangedFileOffersReloadAndSaveAnywayAndNeverOverwritesSilently() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        editor.draft.prompt = "my edit"
        api.saveRefusal = AgentCodedError(code: AgentCodedError.agentChanged, message: "changed")
        editor.save()
        await waitUntil("conflict") { editor.saveConflict }
        XCTAssertTrue(api.savedDefinitions.isEmpty, "nothing was written")
        XCTAssertNil(editor.failure)
        XCTAssertTrue(editor.hasUnsavedChanges)

        api.saveRefusal = nil
        editor.saveAnyway()
        await waitUntil("overwritten") { editor.showsSaved }
        XCTAssertEqual(api.savedPreconditions.last, AgentSavePrecondition.none, "Save anyway sends no digest")
        XCTAssertFalse(editor.saveConflict)
        XCTAssertEqual(api.savedDefinitions.last?["prompt"] as? String, "my edit")

        var onDisk = saved(digest: "d9")
        onDisk.prompt = "from disk"
        api.agents = [onDisk]
        editor.draft.prompt = "another edit"
        api.saveRefusal = AgentCodedError(code: AgentCodedError.agentChanged, message: "changed")
        editor.save()
        await waitUntil("conflict again") { editor.saveConflict }
        api.saveRefusal = nil
        editor.reloadFromDisk()
        await waitUntil("reloaded") { !editor.saveConflict && editor.draft.prompt == "from disk" }
        XCTAssertFalse(editor.hasUnsavedChanges)
        XCTAssertEqual(editor.draft.trustDigest, "d9")
    }

    // MARK: Dry run

    func testADryRunSendsTheFormAndWritesNothing() async throws {
        let api = StubAgentsAPI()
        let editor = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        editor.setTitle("Daily", debounce: .zero)
        editor.draft.prompt = "do it"
        await waitUntil("handle") { editor.draft.name == "daily" }
        XCTAssertTrue(editor.canDryRun, "a never-saved agent can be dry-run")
        editor.startDryRun()
        await waitUntil("started") { !api.startedRequests.isEmpty }
        let request = api.startedRequests[0]
        XCTAssertTrue(request.dryRun)
        XCTAssertEqual(request.params["dryRun"] as? Bool, true)
        XCTAssertEqual((request.params["definition"] as? [String: Any])?["prompt"] as? String, "do it")
        XCTAssertEqual(request.params["scope"] as? String, "project")
        XCTAssertFalse(api.calls.contains("save"), "no file is created or overwritten")
        XCTAssertTrue(api.savedDefinitions.isEmpty)
        XCTAssertNil(editor.draft.savedName)
        editor.stopWatchingDryRun()
        await waitUntil("stopped") { !editor.isDryRunning }
        XCTAssertNil(AgentRunRequest(name: "a").params["definition"], "a real start never carries a form")
    }

    func testCreateAndDryRunSavesFirstBecauseTheUserAskedToCreate() async throws {
        let api = StubAgentsAPI()
        let editor = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        editor.setTitle("Daily", debounce: .zero)
        editor.draft.prompt = "do it"
        await waitUntil("handle") { editor.draft.name == "daily" }
        editor.save(thenDryRun: true)
        await waitUntil("started") { !api.startedRequests.isEmpty }
        XCTAssertTrue(api.calls.contains("save"))
        editor.stopWatchingDryRun()
    }

    // MARK: wrong_runtime

    func testAStartTheRuntimeDoesNotOwnGoesToTheChatRuntime() async throws {
        let api = StubAgentsAPI()
        api.startRefusal = AgentCodedError(code: AgentCodedError.wrongRuntime, message: "no")
        let chat = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.chatRuntime = { chat }
        var opened: String?
        model.onOpenSession = { opened = $0 }
        model.runNow(saved())
        await waitUntil("opened") { opened != nil }
        XCTAssertEqual(chat.startedRequests.map(\.name), ["daily"], "the same request, one runtime further")

        let editor = try openEditor(api)
        editor.chatRuntime = { chat }
        editor.runNow()
        await waitUntil("editor start") { chat.startedRequests.count == 2 }
    }

    func testAMentionTheRuntimeDoesNotOwnGoesToTheChatRuntimeToo() async throws {
        let api = StubAgentsAPI()
        api.startRefusal = AgentCodedError(code: AgentCodedError.wrongRuntime, message: "no")
        let chat = StubAgentsAPI()
        let model = ChatInputViewModel()
        let id = try await model.startMention(
            .init(name: "daily", extraText: "now"), projectId: "p1", attachments: [], fromSessionId: nil, api: api, chatRuntime: { chat }
        )
        XCTAssertEqual(id, "session-1")
        XCTAssertEqual(chat.startedRequests.first?.extraText, "now")
    }

    func testWithoutAChatRuntimeTheWrongRuntimeAnswerSaysSo() async throws {
        let api = StubAgentsAPI()
        api.startRefusal = AgentCodedError(code: AgentCodedError.wrongRuntime, message: "no")
        let model = AgentsViewModel(api: api)
        var notice: String?
        model.onNotice = { text, _ in notice = text }
        model.runNow(saved())
        await waitUntil("notice") { notice != nil }
        XCTAssertTrue(notice?.contains(String(localized: "Chat is not running, so automations cannot be reached.")) == true, notice ?? "")
    }

    func testACodedAnswerBecomesACodedError() throws {
        let data = Data(#"{"result":{"success":false,"error":"nope","errorCode":"wrong_runtime"}}"#.utf8)
        let chat = ChatRuntimeAgents(port: 1, token: "t") { _ in data }
        let expectation = expectation(description: "refused")
        Task { @MainActor in
            do {
                _ = try await chat.runAgent(name: "a", test: false, projectId: nil, extraText: nil)
            } catch let error as AgentCodedError {
                XCTAssertEqual(error.code, AgentCodedError.wrongRuntime)
                expectation.fulfill()
            } catch {
                XCTFail("\(error)")
            }
        }
        wait(for: [expectation], timeout: 2)
    }

    // MARK: Serving verdict

    func testServingVerdictDecodesTolerantly() throws {
        let info = try JSONDecoder().decode(ModelServingSlotsInfo.self, from: Data(#"{"locality":"local","slots":1,"warn":true,"gated":true}"#.utf8))
        XCTAssertTrue(info.warn && info.gated)
        let old = try JSONDecoder().decode(ModelServingSlotsInfo.self, from: Data(#"{"locality":"local","slots":1}"#.utf8))
        XCTAssertFalse(old.warn || old.gated, "an older runtime shows no note")
    }
}
