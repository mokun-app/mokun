import XCTest
@testable import Mokun

@MainActor
final class AgentExplicitSaveTests: XCTestCase {
    private func openEditor(_ api: StubAgentsAPI) throws -> AgentEditorModel {
        api.agents = [AgentSummary(name: "daily", title: "Daily", description: "d", prompt: "do it", source: "project", readOnly: false)]
        let model = AgentsViewModel(api: api)
        model.edit(api.agents[0])
        return try XCTUnwrap(model.editor)
    }

    func testSaveStaysInTheEditorAndShowsSavedUntilTheNextEdit() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        var closed = false
        editor.onSaved = { closed = true }
        editor.draft.prompt = "changed"
        XCTAssertTrue(editor.hasUnsavedChanges)
        XCTAssertFalse(editor.showsSaved)

        editor.save()
        await waitUntil("saved") { !editor.isSaving && api.calls.contains("save") }
        XCTAssertFalse(closed, "Save no longer leaves the editor")
        XCTAssertTrue(editor.showsSaved)
        XCTAssertFalse(editor.hasUnsavedChanges)

        editor.draft.prompt = "changed again"
        XCTAssertFalse(editor.showsSaved, "the unsaved mark is the one dirty indicator")
    }

    func testRunNowWithEditsSavesFirstThenRunsTheSavedVersion() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        XCTAssertFalse(editor.startsAfterSaving)
        editor.draft.prompt = "changed"
        XCTAssertTrue(editor.startsAfterSaving, "the label becomes Save and run")

        editor.runNow()
        await waitUntil("run") { api.calls.contains("run:daily:false") }
        XCTAssertEqual(api.calls.filter { $0 == "save" || $0.hasPrefix("run:") }, ["save", "run:daily:false"])
        XCTAssertFalse(editor.hasUnsavedChanges)
    }

    func testRunNowWithoutEditsDoesNotSave() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        editor.runNow()
        await waitUntil("run") { api.calls.contains("run:daily:false") }
        XCTAssertFalse(api.calls.contains("save"))
    }

    func testAFailedSaveStartsNothing() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        editor.draft.prompt = "changed"
        api.saveError = APIError.serverError("disk full")

        editor.runNow()
        await waitUntil("failed") { editor.failure?.kind == .save && !editor.isStartingRun }
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("run:") })
        XCTAssertTrue(editor.hasUnsavedChanges)

        editor.testRun()
        await waitUntil("failed again") { !editor.isTesting && editor.failure?.kind == .save }
        XCTAssertFalse(api.calls.contains { $0.hasPrefix("run:") })
    }

    func testTestRunWithEditsSavesThenStartsATestRun() async throws {
        let api = StubAgentsAPI()
        let editor = try openEditor(api)
        editor.draft.prompt = "changed"
        editor.testRun()
        await waitUntil("test run") { api.calls.contains("run:daily:true") }
        XCTAssertEqual(api.calls.filter { $0 == "save" || $0.hasPrefix("run:") }, ["save", "run:daily:true"])
    }

    func testANewAgentSavesBeforeItsTestRun() async throws {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.beginNew(instruction: "Summarise the inbox", title: "Inbox")
        await waitUntil("handle") { model.editor?.draft.name.isEmpty == false }
        let editor = try XCTUnwrap(model.editor)
        XCTAssertTrue(editor.startsAfterSaving)
        XCTAssertFalse(editor.canStartRun, "Run now needs an agent on disk; the test run saves a new one")
        editor.testRun()
        await waitUntil("test run") { api.calls.contains { $0.hasPrefix("run:") && $0.hasSuffix(":true") } }
        XCTAssertEqual(api.calls.first { $0 == "save" }, "save")
    }

    // MARK: Time zone header

    func testEveryProbeRequestCarriesTheHostTimeZone() throws {
        let request = try XCTUnwrap(AgentStatusProbe.request(port: 1, token: "t"))
        XCTAssertEqual(request.value(forHTTPHeaderField: HostTimeZoneHeader.name), TimeZone.current.identifier)
        XCTAssertEqual(HostTimeZoneHeader.name, "X-Mokun-Time-Zone")
    }

    func testTheHeaderFollowsTheZoneGiven() throws {
        var request = URLRequest(url: try XCTUnwrap(URL(string: "http://127.0.0.1:1")))
        HostTimeZoneHeader.apply(to: &request, zone: try XCTUnwrap(TimeZone(identifier: "Asia/Tokyo")))
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Mokun-Time-Zone"), "Asia/Tokyo")
    }

    // MARK: Quit confirmation

    private func status(keepAlive: Bool) -> AgentsStatus {
        AgentsStatus(waiting: [], nextRuns: [], keepAlive: keepAlive)
    }

    func testQuitNamesWhatItWouldEnd() {
        let task = QuitConfirmation.Loss.work(running: [], outlivesWindow: true)
        func loss(working: Bool, _ status: AgentsStatus?, running: [RunningWork] = []) -> QuitConfirmation.Loss? {
            QuitConfirmation.loss(working: working, running: running, status: status, quitReason: nil)
        }
        XCTAssertEqual(loss(working: false, status(keepAlive: true)), .schedules)
        XCTAssertNil(loss(working: false, status(keepAlive: false)))
        XCTAssertNil(loss(working: false, nil))
        XCTAssertEqual(loss(working: true, nil), task)
        XCTAssertEqual(loss(working: true, status(keepAlive: true)), task, "the task in progress is lost for good")
        let server = [RunningWork(kind: .command, name: "npm run dev")]
        XCTAssertEqual(loss(working: false, nil, running: server), .work(running: server, outlivesWindow: false))
    }

    func testQuitDoesNotAskWhenTheSystemShutsDownOrLogsOut() {
        func loss(_ reason: UInt32) -> QuitConfirmation.Loss? {
            QuitConfirmation.loss(working: true, running: [], status: status(keepAlive: true), quitReason: reason)
        }
        XCTAssertNil(loss(0x7368_7574))
        XCTAssertNil(loss(0x726C_676F))
        XCTAssertNotNil(loss(0x7175_6961), "a plain quit-all still asks")
    }

    func testTheQuestionNamesWhatRuns() {
        let answer = #"{"running":[{"kind":"chat","name":"Count bikes"},{"kind":"later","name":"x"},{"kind":"terminal","name":"vim"}]}"#
        let rows = RunningWork.rows(activityJSON: Data(answer.utf8))
        XCTAssertEqual(rows, [.init(kind: .chat, name: "Count bikes"), .init(kind: .terminal, name: "vim")])
        let text = QuitConfirmation.workText(running: rows, outlivesWindow: false)
        XCTAssertTrue(text.contains("Count bikes") && text.contains("vim"))
        let many = (1...8).map { RunningWork(kind: .command, name: "job \($0)") }
        XCTAssertTrue(RunningWork.list(many).hasSuffix("+3"))
        XCTAssertFalse(RunningWork.list(many).contains("job 6"))
        XCTAssertEqual(RunningWork.rows(activityJSON: Data("{}".utf8)), [])
    }

    // MARK: Runtime connection

    func testARuntimeComingBackOnANewPortReconnects() async {
        let connection = RuntimeConnectionModel()
        var connected: [String] = []
        var disconnects = 0
        connection.connect = { port, token in connected.append("\(port)|\(token)") }
        connection.disconnect = { disconnects += 1 }
        connection.portChanged(to: 9001, token: "a")
        connection.portChanged(to: 9001, token: "a")
        await waitUntil("connected") { connected.count == 1 }
        connection.portChanged(to: nil, token: "")
        XCTAssertEqual(disconnects, 1)
        connection.portChanged(to: 9002, token: "b")
        await waitUntil("reconnected") { connected.count == 2 }
        XCTAssertEqual(connected, ["9001|a", "9002|b"])
    }

    // MARK: Pending

    private func pending(reasonText: String? = nil, due: String = "2026-11-13T08:00:00.000Z", next: String = "2026-11-13T08:07:00.000Z") -> AgentPending {
        AgentPending(kind: "schedule", dueSince: due, scheduledFor: nil, fileCount: nil, attempts: 1, nextAttemptAt: next, reasonText: reasonText)
    }

    func testPendingLineNamesWhenItWasDueAndWhenItTriesNext() throws {
        let utc = TimeZone(identifier: "UTC")!
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = utc
        let now = try XCTUnwrap(AgentTriggerFormat.parseISO("2026-11-13T09:00:00Z"))
        let line = try XCTUnwrap(AgentPendingLine.make(pending(reasonText: "The model lan cannot be reached."), now: now, locale: Locale(identifier: "en_GB"), calendar: calendar))
        XCTAssertEqual(line.headline, "Due since 08:00 · next try 08:07")
        XCTAssertEqual(line.reason, "The model lan cannot be reached.")
    }

    func testAPendingLineWithoutAnAttemptHasNoReason() throws {
        XCTAssertNil(try XCTUnwrap(AgentPendingLine.make(pending())).reason)
    }

    func testStatusEntryDecodesPendingAndSkipsBrokenOnes() throws {
        let json = """
        {"name":"daily","title":"Daily","projectId":"p","paused":false,
         "pending":[{"kind":"folder","dueSince":"2026-11-13T08:00:00Z","fileCount":2,"attempts":0,"nextAttemptAt":"2026-11-13T08:01:00Z"},{"kind":3}]}
        """
        let entry = try JSONDecoder().decode(AgentsStatus.Entry.self, from: Data(json.utf8))
        XCTAssertEqual(entry.pending.count, 1)
        XCTAssertEqual(entry.pending[0].fileCount, 2)
        XCTAssertNil(entry.pending[0].reasonText)
    }

    func testViewModelKeepsPendingEntriesByAgent() {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        model.applyStatus(AgentsStatus(
            waiting: [], nextRuns: [], agents: [AgentsStatus.Entry(name: "daily", title: "Daily", projectId: "", pending: [pending()])], keepAlive: true
        ))
        XCTAssertEqual(model.pending(name: "daily", projectId: nil).count, 1)
        XCTAssertTrue(model.pending(name: "other", projectId: nil).isEmpty)
    }

    func testSchedulesAndFoldersNeedMokunRunning() {
        let api = StubAgentsAPI()
        let model = AgentsViewModel(api: api)
        XCTAssertFalse(model.hasTriggersNeedingMokun)
        XCTAssertTrue(AgentTrigger.folder(AgentFolderTrigger(path: "/tmp/in")).needsMokunRunning)
    }
}
