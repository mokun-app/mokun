import XCTest
@testable import Mokun

@MainActor
final class AgentPreflightTests: XCTestCase {
    func testEveryRuntimeCodeHasASentenceWithItsSubject() {
        let cases: [(String, String)] = [
            ("model_no_endpoint", "qwen"), ("model_unreachable", "qwen"), ("mcp_not_connected", "Linear"),
            ("script_not_granted", "make"), ("folder_missing", "~/Inbox"), ("folder_unreadable", "~/Inbox")
        ]
        for (code, subject) in cases {
            let sentence = AgentDiagnosticText.sentence(AgentDiagnostic(code: code, subject: subject))
            XCTAssertTrue(sentence.contains(subject), "\(code): \(sentence)")
            XCTAssertFalse(sentence.contains(code), "the code is not a sentence: \(sentence)")
        }
        let unknown = AgentDiagnosticText.sentence(AgentDiagnostic(code: "future_code", subject: "x"))
        XCTAssertFalse(unknown.contains("future_code"), "an unknown code reads as a generic sentence, never as the code")
    }

    func testTrustAndRefusalsAreWordedFromBlockedProblems() throws {
        let trust = AgentDiagnosticText.sentence(AgentDiagnostic(code: "needs_trust", subject: "daily"))
        XCTAssertFalse(trust.contains("needs_trust"))
        let result: [String: Any] = [
            "success": false, "error": "needs_trust:daily",
            "blocked": ["problems": [["code": "needs_trust", "subject": "daily"], ["code": "folder_missing", "subject": "~/In"]]]
        ]
        let refusal = try XCTUnwrap(AgentRunRefusal(result: result))
        XCTAssertTrue(refusal.needsTrust)
        XCTAssertFalse(refusal.localizedDescription.contains("needs_trust"))
        XCTAssertTrue(refusal.localizedDescription.contains("~/In"))
        // Without a `blocked` list the machine `error` string is parsed, and a bare code never shows.
        let parsed = try XCTUnwrap(AgentRunRefusal(result: ["success": false, "error": "needs_trust:daily"]))
        XCTAssertTrue(parsed.needsTrust)
        XCTAssertFalse(parsed.localizedDescription.contains("needs_trust"))
        let bare = try XCTUnwrap(AgentRunRefusal(result: ["success": false, "error": "agent_not_runnable"]))
        XCTAssertFalse(bare.localizedDescription.contains("agent_not_runnable"))
        let plain = try XCTUnwrap(AgentRunRefusal(result: ["success": false, "error": "Disk full"]))
        XCTAssertEqual(plain.localizedDescription, "Disk full")
        XCTAssertNil(AgentRunRefusal(result: ["success": false]))
    }

    func testARemovedQueuedRunReadsAsASentence() {
        XCTAssertFalse(AgentDiagnosticText.humanize("queue_removed").contains("queue_removed"))
    }

    func testAFailedRunNotificationNeverShowsAMachineCode() {
        XCTAssertFalse(AgentDiagnosticText.humanize("needs_trust:daily").contains("needs_trust"))
        XCTAssertEqual(AgentDiagnosticText.humanize("boom"), "boom")
    }

    func testSkipCountReadsAsATimesCount() {
        XCTAssertNil(AgentDiagnosticText.skipText(count: nil))
        XCTAssertNil(AgentDiagnosticText.skipText(count: 1))
        XCTAssertEqual(AgentDiagnosticText.skipText(count: 12), "Skipped 12×")
        let json = #"{"sessionId":"s","agent":"a","title":"A","trigger":"schedule","status":"skipped","startedAt":1,"problem":true,"reason":"agent_busy","skipCount":12,"deliveredFile":"library/agent-runs/a/x.md"}"#
        let run = try? JSONDecoder().decode(AgentInboxRun.self, from: Data(json.utf8))
        let row = run.map { AgentInboxRow.make($0) }
        XCTAssertEqual(row?.skipNote, "Skipped 12×")
        XCTAssertTrue(row?.reason?.contains("12×") == true)
        XCTAssertEqual(row?.deliveredFile, "library/agent-runs/a/x.md")
    }

    func testRowSummaryNamesTheFirstProblemAndCountsTheRest() {
        XCTAssertNil(AgentDiagnosticText.summary([]))
        let one = [AgentDiagnostic(code: "mcp_not_connected", subject: "Linear")]
        XCTAssertEqual(AgentDiagnosticText.summary(one), AgentDiagnosticText.sentence(one[0]))
        let two = one + [AgentDiagnostic(code: "folder_missing", subject: "~/In")]
        XCTAssertTrue(AgentDiagnosticText.summary(two)?.contains("+1") == true)
    }

    func testCheckResultDecodesAndKeepsTheReadableProblems() throws {
        let json = #"{"success":true,"ok":false,"problems":[{"code":"folder_missing","subject":"~/In"},{"nope":1}],"checkedAt":1760000000000}"#
        let result = try JSONDecoder().decode(AgentCheckResult.self, from: Data(json.utf8))
        XCTAssertFalse(result.ok)
        XCTAssertEqual(result.problems, [AgentDiagnostic(code: "folder_missing", subject: "~/In")])
        XCTAssertEqual(result.checkedAt, 1_760_000_000_000)
        let clean = try JSONDecoder().decode(AgentCheckResult.self, from: Data(#"{"success":true,"ok":true,"problems":[]}"#.utf8))
        XCTAssertTrue(clean.ok)
    }

    func testBlockedReasonParsesTheLedgerString() {
        let parsed = AgentDiagnosticText.parse(blockedReason: "mcp_not_connected:Linear; folder_missing:~/Inbox")
        XCTAssertEqual(parsed, [AgentDiagnostic(code: "mcp_not_connected", subject: "Linear"), AgentDiagnostic(code: "folder_missing", subject: "~/Inbox")])
        XCTAssertTrue(AgentDiagnosticText.parse(blockedReason: "Disk full").isEmpty)
    }

    private func run(status: AgentRunStatus = .completed, problem: Bool = true, reason: String? = nil, problems: [AgentDiagnostic] = [], deliveryError: String? = nil) -> AgentInboxRun {
        AgentInboxRun(sessionId: "s", agent: "a", title: "A", status: status, startedAt: 1_700_000_000_000, problem: problem, reason: reason, problems: problems, deliveryError: deliveryError)
    }

    func testResultsProblemReasonPrefersTheFactsThenDeliveryThenTheRawText() {
        let facts = run(status: .blocked, problems: [AgentDiagnostic(code: "mcp_not_connected", subject: "Linear")], deliveryError: "x")
        XCTAssertEqual(AgentDiagnosticText.reason(for: facts), AgentDiagnosticText.sentence(facts.problems[0]))

        let delivery = run(deliveryError: "disk full")
        XCTAssertTrue(AgentDiagnosticText.reason(for: delivery)?.contains("disk full") == true)
        XCTAssertEqual(AgentStatusPill.make(for: delivery), .completed, "the answer exists; only the file is missing")

        let ledger = run(status: .blocked, reason: "folder_missing:~/In")
        XCTAssertTrue(AgentDiagnosticText.reason(for: ledger)?.contains("~/In") == true)
        XCTAssertNotNil(AgentDiagnosticText.reason(for: run(status: .skipped, reason: "missed")))
        XCTAssertEqual(AgentDiagnosticText.reason(for: run(status: .failed, reason: "Disk full")), "Disk full")
        XCTAssertNil(AgentDiagnosticText.reason(for: run(problem: false, reason: "paused")), "a skip the user chose is not a problem")
    }

    func testInboxRunDecodesProblemsAndDeliveryError() throws {
        let json = """
        [{"sessionId":"s1","agent":"a","title":"A","projectId":"p","trigger":"external","startedAt":1700000000000,"status":"blocked","problem":true,
          "problems":[{"code":"script_not_granted","subject":"make"}],"deliveryError":"no space","deliveredFile":"library/agent-runs/a/x.md"}]
        """
        let runs = try JSONDecoder().decode([AgentInboxRun].self, from: Data(json.utf8))
        XCTAssertEqual(runs[0].trigger, .external)
        XCTAssertEqual(runs[0].problems.first?.code, "script_not_granted")
        XCTAssertEqual(runs[0].deliveryError, "no space")
    }

    func testAgentRowShowsTheProblemPillUnlessPausedOrWaiting() {
        let broken = AgentSummary(name: "a", title: "A", diagnostics: [AgentDiagnostic(code: "folder_missing", subject: "~/In")])
        XCTAssertEqual(AgentStatusPill.make(for: broken), .misconfigured)
        XCTAssertEqual(AgentStatusPill.misconfigured.tone, .attention)
        var paused = broken
        paused.paused = true
        XCTAssertEqual(AgentStatusPill.make(for: paused), .paused)
        var waiting = broken
        waiting.waiting = true
        XCTAssertEqual(AgentStatusPill.make(for: waiting), .waiting)
    }

    // MARK: Script agents

    func testScriptGrantStateIsTheRuntimesVerdictOnTheSavedAgent() {
        func editor(granted: Bool?) -> AgentEditorModel {
            let agent = AgentSummary(name: "backup", title: "Backup", mode: "script", script: "./backup.sh", scriptGranted: granted)
            return AgentEditorModel(api: ScriptAPI(), draft: AgentDraft(editing: agent), takenNames: [])
        }
        XCTAssertEqual(editor(granted: true).scriptGrantState, .granted)
        XCTAssertEqual(editor(granted: false).scriptGrantState, .notGranted)
        XCTAssertEqual(editor(granted: nil).scriptGrantState, .checkedWhenSaved, "an older runtime says nothing, and the client does not guess")

        let edited = editor(granted: true)
        edited.draft.script = "./other.sh"
        XCTAssertEqual(edited.scriptGrantState, .checkedWhenSaved, "the verdict is about the saved script")
        let regranted = editor(granted: false)
        regranted.draft.grants = ["Bash(./backup.sh)"]
        XCTAssertEqual(regranted.scriptGrantState, .checkedWhenSaved, "the verdict is about the saved grants")
        XCTAssertEqual(AgentEditorModel(api: ScriptAPI(), draft: AgentDraft(), takenNames: []).scriptGrantState, .checkedWhenSaved)
    }

    func testScriptGrantedDecodesFromTheListing() throws {
        let json = #"{"name":"b","title":"B","mode":"script","script":"make","scriptGranted":true,"didNotRun":{"code":"missed","at":1700000000000}}"#
        let agent = try JSONDecoder().decode(AgentSummary.self, from: Data(json.utf8))
        XCTAssertEqual(agent.scriptGranted, true)
        XCTAssertEqual(agent.didNotRun, AgentDidNotRun(code: "missed", subject: nil, at: 1_700_000_000_000))
        let old = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"b"}"#.utf8))
        XCTAssertNil(old.scriptGranted)
        XCTAssertNil(old.didNotRun)
        XCTAssertTrue(old.pending.isEmpty)
    }

    func testEditorWritesAScriptAgentAndAllowsItsCommandInOneClick() async throws {
        let editor = AgentEditorModel(api: ScriptAPI(), draft: AgentDraft(), takenNames: [])
        editor.setTitle("Backup")
        editor.setName("backup")
        editor.draft.usesScript = true
        XCTAssertEqual(editor.problem, .script, "a script agent needs its command, not instructions")
        editor.draft.script = "  ./backup.sh  "
        XCTAssertNil(editor.problem)
        XCTAssertEqual(editor.scriptGrantState, .checkedWhenSaved, "a new agent has no saved verdict yet")
        editor.allowScriptCommand()
        await waitUntil("grant added") { !editor.draft.grants.isEmpty }
        XCTAssertEqual(editor.draft.grants, ["Bash(./backup.sh)"])

        let definition = editor.draft.definition()
        XCTAssertEqual(definition["mode"] as? String, "script")
        XCTAssertEqual(definition["script"] as? String, "./backup.sh")
        XCTAssertEqual(definition["prompt"] as? String, "Backup", "the file needs a body; the title stands in")
        XCTAssertEqual(definition["session"] as? String, "new")

        editor.draft.usesScript = false
        XCTAssertEqual(editor.problem, .instruction)
        XCTAssertNil(editor.draft.definition()["script"])
        XCTAssertEqual(editor.draft.definition()["mode"] as? String, "agent")
    }

    func testARefusedScriptCommandKeepsTheRuntimesSentenceAtTheScript() async {
        let api = ScriptAPI()
        api.editFailure = APIError.serverError("That is not one plain command.")
        let editor = AgentEditorModel(api: api, draft: AgentDraft(), takenNames: [])
        editor.draft.usesScript = true
        editor.draft.script = "make && make install"
        editor.allowScriptCommand()
        await waitUntil("refusal") { editor.failure != nil }
        XCTAssertEqual(editor.failure?.kind, .scriptGrant)
        XCTAssertEqual(editor.failure?.message, "That is not one plain command.")
        XCTAssertTrue(editor.draft.grants.isEmpty)
    }

    func testAfterwardsOptionsWriteSessionAndDeliver() {
        var draft = AgentDraft()
        XCTAssertFalse(draft.continuesInOneChat)
        draft.continuesInOneChat = true
        draft.savesAsFile = true
        let written = draft.definition()
        XCTAssertEqual(written["session"] as? String, "same")
        XCTAssertEqual(written["deliver"] as? [String], ["file"])
        draft.continuesInOneChat = false
        draft.savesAsFile = false
        XCTAssertEqual(draft.definition()["session"] as? String, "new", "new removes the key from the file")
        XCTAssertEqual(draft.definition()["deliver"] as? [String], [], "an empty list removes it")
    }

    func testEditingKeepsToolsOnceAndSpentTriggersByIdentity() {
        let once = AgentTrigger.schedule(AgentSchedule(every: .once, at: "2026-01-01T09:00"))
        let daily = AgentTrigger.schedule(AgentSchedule(every: .day, at: "08:00"))
        let agent = AgentSummary(name: "a", title: "A", tools: ["Read"], triggers: [daily, once], doneTriggers: [1], session: "same", mode: "script", script: "make", deliver: ["file"])
        let draft = AgentDraft(editing: agent)
        XCTAssertEqual(draft.spentTriggerIds, [once.id])
        XCTAssertEqual(draft.definition()["tools"] as? [String], ["Read"])
        XCTAssertTrue(draft.continuesInOneChat && draft.savesAsFile && draft.usesScript)
        XCTAssertNil(AgentDraft().definition()["tools"], "a new agent leaves the file's tools alone")
    }

    func testCheckNowAsksTheRuntimeAboutTheSavedAgentAndShowsItsProblems() async throws {
        let api = ScriptAPI()
        api.check = AgentCheckResult(ok: false, problems: [AgentDiagnostic(code: "mcp_not_connected", subject: "Linear")])
        var draft = AgentDraft(editing: AgentSummary(name: "brief", title: "Brief", diagnostics: [AgentDiagnostic(code: "folder_missing", subject: "~/Old")]))
        draft.savedName = "brief"
        let editor = AgentEditorModel(api: api, draft: draft, takenNames: [])
        XCTAssertEqual(editor.diagnostics.first?.code, "folder_missing", "what the list carried shows before the first check")
        editor.checkNow()
        await waitUntil("editor.checkResult != nil") { editor.checkResult != nil }
        XCTAssertEqual(editor.diagnostics, [AgentDiagnostic(code: "mcp_not_connected", subject: "Linear")])
        XCTAssertEqual(api.checked, ["brief"])
        XCTAssertFalse(editor.isChecking)
    }

    func testStartedFromOutsideReadsAsSuch() {
        let origin = SessionRunOrigin(agent: "brief", trigger: "external", scheduledFor: nil)
        let bubble = AgentTriggerBubble.make(origin: origin, messageText: "Do it", startedAt: Date(), agent: nil)
        XCTAssertEqual(bubble.systemImage, "arrow.up.forward.app")
        XCTAssertFalse(bubble.text.isEmpty)
        XCTAssertNotEqual(bubble.text, AgentTriggerBubble.make(origin: SessionRunOrigin(agent: "brief", trigger: "manual", scheduledFor: nil), messageText: "", startedAt: Date(), agent: nil).text)
        XCTAssertNotNil(AgentRunRow.note(origin: origin, status: .idle))
        XCTAssertEqual(AgentRunTrigger.external.title, String(localized: "Started from outside Mokun"))
    }
}

@MainActor
private final class ScriptAPI: AgentsAPI {
    var check = AgentCheckResult(ok: true)
    private(set) var checked: [String] = []
    var editFailure: Error?

    func checkAgent(name: String, projectId: String?) async throws -> AgentCheckResult {
        checked.append(name)
        return check
    }

    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult {
        if let editFailure { throw editFailure }
        let rules = change.json["rules"] as? [String] ?? (change.json["text"] as? String).map { ["Bash(\($0))"] } ?? []
        return AgentGrantEditResult(success: true, grants: grants + rules.filter { !grants.contains($0) })
    }

    func listAgents() async throws -> [AgentSummary] { [] }
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
    func deleteAgent(scope: AgentScope, name: String) async throws {}
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "run" }
    func listAgentRuns(name: String) async throws -> [AgentRunInfo] { [] }
    func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] { [] }
    func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {}
    func setAgentsPaused(_ paused: Bool) async throws {}
    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
    func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo {
        ModelServingSlotsInfo(locality: "remote", slots: nil)
    }
    func runDigest(sessionId: String) async throws -> AgentRunDigest { AgentRunDigest(tools: [], steps: [], excerpt: nil) }
    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {}
    func endAgentRun(sessionId: String) async throws {}
}
