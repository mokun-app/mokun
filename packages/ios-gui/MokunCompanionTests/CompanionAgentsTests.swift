import XCTest
@testable import MokunCompanion

/// `agentsStatus` on the state stream, the results inbox, and the pure
/// decision for which agent and chat events become local notifications.
final class CompanionAgentsTests: XCTestCase {
    private func decode(_ json: String) throws -> CompanionState {
        try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
    }

    private let statusJSON = #"""
    {"agentsStatus":{"waiting":[{"sessionId":"s1","agent":"digest","title":"Daily digest","projectId":"p1","toolName":"shell","toolLabel":"Run a command","reason":"Needs a shell","rememberRule":"Bash(ls)"},{"nope":1}],
     "unreadCount":2,"paused":true,"nextRuns":[],"keepAlive":true,
     "agents":[{"name":"digest","title":"Daily digest","projectId":"p1","nextRunAt":"2026-11-08T07:00:00.000Z","paused":false,"diagnostics":[{"code":"model_unreachable","subject":"m"}]}]}}
    """#

    func testAgentsStatusDecodesFromAStateFrameAndSkipsUnreadableElements() throws {
        let state = try decode(statusJSON)
        let status = try XCTUnwrap(state.agentsStatus)
        XCTAssertEqual(status.waiting.map(\.sessionId), ["s1"])
        XCTAssertEqual(status.waiting.first?.askLabel, "Run a command")
        XCTAssertEqual(status.unreadCount, 2)
        XCTAssertTrue(status.paused)
        XCTAssertEqual(status.agents.first?.problemCount, 1)
        XCTAssertEqual(status.agents.first?.nextRunAt, "2026-11-08T07:00:00.000Z")
    }

    func testAgentsStatusPatchReplacesAndNullClears() throws {
        var state = try decode(statusJSON)
        state.apply(patch: try decode(#"{"agentsStatus":{"waiting":[],"unreadCount":0,"paused":false,"agents":[]}}"#))
        XCTAssertEqual(state.agentsStatus?.waiting.count, 0)
        XCTAssertEqual(state.agentsStatus?.paused, false)
        state.apply(patch: try decode(#"{"contextTokens":5}"#))
        XCTAssertNotNil(state.agentsStatus, "a patch without the key keeps the status")
        state.apply(patch: try decode(#"{"agentsStatus":null}"#))
        XCTAssertNil(state.agentsStatus)
    }

    func testInboxAndRosterReplyShapesDecode() throws {
        let inbox = #"""
        {"result":{"success":true,"runs":[
          {"sessionId":"r1","agent":"digest","title":"Daily digest","projectId":"p1","trigger":"schedule","startedAt":1000,"status":"completed","endedAt":2000,"unread":true,"problem":false,"notifyMode":"when_result"},
          {"sessionId":"r2","agent":"digest","title":"Daily digest","projectId":"p1","trigger":"schedule","startedAt":3000,"status":"blocked","unread":false,"problem":true,"reason":"Model offline"},
          {"agent":"broken"}]}}
        """#
        let decoded = try JSONDecoder().decode(
            CompanionAgentsReply<CompanionAgentInboxResult>.self, from: Data(inbox.utf8))
        let runs = try XCTUnwrap(decoded.result?.runs)
        XCTAssertEqual(runs.map(\.sessionId), ["r1", "r2"])
        XCTAssertTrue(runs[0].unread)
        XCTAssertFalse(runs[1].hasChat, "a blocked run never started, so there is no chat")
        func run(_ json: String) throws -> CompanionAgentInboxRun {
            try JSONDecoder().decode(CompanionAgentInboxRun.self, from: Data(json.utf8))
        }
        XCTAssertFalse(try run(#"{"sessionId":"skipped:ab12:digest:1","status":"skipped"}"#).hasChat, "a skipped occurrence has no chat either")
        XCTAssertFalse(try run(#"{"sessionId":"r3","status":"completed","hasChat":false}"#).hasChat, "the Mac's word wins over the status")
        XCTAssertTrue(try run(#"{"sessionId":"r4","status":"skipped","hasChat":true}"#).hasChat)

        let roster = #"{"result":{"success":true,"agents":[{"name":"digest","source":"project","paused":true,"path":"/x","notifyMode":"never"},{"name":"imp","source":"claude-project","readOnly":true}]}}"#
        let agents = try XCTUnwrap(JSONDecoder().decode(
            CompanionAgentsReply<CompanionAgentListResult>.self, from: Data(roster.utf8)).result?.agents)
        XCTAssertEqual(agents.first?.writeScope, "project")
        XCTAssertNil(agents.last?.writeScope, "imports are read-only: no pause")
    }

    func testSessionActivityKeepsTheRunOutcome() throws {
        let state = try decode(#"{"sessionActivity":{"c1":{"generating":false,"phase":"failed","outcome":"failed","error":"boom"}}}"#)
        XCTAssertEqual(state.sessionActivity?["c1"]?.outcome, "failed")
    }

    // MARK: Notification decision

    func testShouldPostMatchesTheSharedNotificationContract() throws {
        struct Case: Decodable {
            let name: String, event: String, level: String
            let appActive: Bool, sessionFocused: Bool, notify: Bool
        }
        struct Contract: Decodable { let cases: [Case] }
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/notification-levels.json")
        let contract = try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
        XCTAssertFalse(contract.cases.isEmpty)
        for c in contract.cases {
            let event = try XCTUnwrap(CompanionNotificationEvent(rawValue: c.event), c.name)
            XCTAssertEqual(
                CompanionNotificationPlanner.shouldPost(
                    event, level: CompanionNotificationLevel(setting: c.level),
                    appIsActive: c.appActive, sessionFocused: c.sessionFocused),
                c.notify, c.name)
        }
    }

    private func snapshot(
        chats: [String: CompanionChatRow] = [:], waiting: [CompanionAgentWaiting] = []
    ) -> CompanionNotificationSnapshot {
        var snapshot = CompanionNotificationSnapshot()
        snapshot.chats = chats
        snapshot.waiting = waiting
        return snapshot
    }

    private func plan(
        _ old: CompanionNotificationSnapshot, _ new: CompanionNotificationSnapshot,
        agentSessions: Set<String> = [], level: CompanionNotificationLevel = .all,
        active: Bool = false, displayed: String? = nil
    ) -> CompanionNotificationPlanner.Plan {
        CompanionNotificationPlanner.plan(
            previous: old, next: new, agentSessionIds: agentSessions, level: level,
            appIsActive: active, displayedSessionId: displayed, titleOf: { $0 == "c1" ? "Trip plan" : nil })
    }

    func testNewWaitingRunPostsOnceAndClearsWhenAnswered() {
        let item = CompanionAgentWaiting(sessionId: "s1", agent: "digest", title: "Daily digest", toolLabel: "Run a command")
        let waiting = snapshot(waiting: [item])
        let posted = plan(snapshot(), waiting)
        XCTAssertEqual(posted.post.map(\.id), ["mokun.agent.waiting.s1"])
        XCTAssertEqual(posted.post.first?.sessionId, "s1")
        XCTAssertTrue(posted.post.first?.body.contains("Run a command") == true)
        XCTAssertTrue(plan(waiting, waiting).post.isEmpty, "an unchanged ask is not announced again")
        XCTAssertEqual(plan(waiting, snapshot()).clear, ["mokun.agent.waiting.s1"])
    }

    func testADryRunQuestionDecodesItsHintAndNothingElseIsRequired() throws {
        func decode(_ dryRun: String) throws -> CompanionAgentWaiting {
            try JSONDecoder().decode(CompanionAgentWaiting.self, from: Data(
                #"{"sessionId":"s1","agent":"digest","title":"Daily digest","toolLabel":"Close an issue","askId":"c9","dryRun":\#(dryRun)}"#.utf8))
        }
        XCTAssertEqual(try decode(#"{"hint":"destructive","argsSummary":"id: 4"}"#).dryRun, .init(hint: .destructive))
        XCTAssertEqual(try decode("{}").dryRun, .init(hint: nil))
        XCTAssertEqual(try decode(#"{"hint":"sideways"}"#).dryRun, .init(hint: nil), "a claim this build does not know is no claim")
        let plain = try JSONDecoder().decode(CompanionAgentWaiting.self, from: Data(#"{"sessionId":"s2"}"#.utf8))
        XCTAssertNil(plain.dryRun, "an ordinary ask keeps its own answers")
    }

    func testChatEndsFollowTheLevelAndSkipAgentRunChats() {
        var running = CompanionChatRow(); running.generating = true
        var failed = CompanionChatRow(); failed.outcome = "failed"; failed.error = "Rate limited"
        var done = CompanionChatRow(); done.outcome = "completed"

        let failure = plan(snapshot(chats: ["c1": running]), snapshot(chats: ["c1": failed]), level: .important)
        XCTAssertEqual(failure.post.first?.body, "Rate limited")
        XCTAssertEqual(failure.post.first?.title, "Trip plan")

        XCTAssertTrue(plan(snapshot(chats: ["c1": running]), snapshot(chats: ["c1": done]), level: .important).post.isEmpty)
        XCTAssertEqual(plan(snapshot(chats: ["c1": running]), snapshot(chats: ["c1": done])).post.count, 1)
        XCTAssertTrue(plan(snapshot(chats: ["c1": running]), snapshot(chats: [:]), active: true, displayed: "c1").post.isEmpty,
                      "the chat on screen stays quiet while the app is in front")
        XCTAssertTrue(plan(snapshot(chats: ["c1": running]), snapshot(chats: ["c1": done]),
                           agentSessions: ["c1"]).post.isEmpty, "agent runs are announced from the inbox")
        XCTAssertTrue(plan(snapshot(chats: ["c1": running]), snapshot(chats: ["c1": CompanionChatRow()]), level: .off).post.isEmpty)
    }

    func testChatAskPostsOnTheRisingEdgeOnly() {
        var asking = CompanionChatRow(); asking.pendingPermission = true
        let posted = plan(snapshot(chats: ["c1": CompanionChatRow()]), snapshot(chats: ["c1": asking]))
        XCTAssertEqual(posted.post.count, 1)
        XCTAssertEqual(plan(snapshot(chats: ["c1": asking]), snapshot(chats: ["c1": asking])).post.count, 0)
        XCTAssertEqual(plan(snapshot(chats: ["c1": asking]), snapshot(chats: ["c1": CompanionChatRow()])).clear,
                       ["mokun.chat.c1.permission"])
    }

    func testAgentRunNoticesHonourNotifyModeQuietAndMemory() {
        let now = 10_000_000.0
        func run(_ id: String, _ status: String, mode: String? = "always", quiet: Bool = false, end: Double = now) -> CompanionAgentInboxRun {
            CompanionAgentInboxRun(sessionId: id, agent: "digest", title: "Daily digest", status: status,
                                   endedAt: end, quiet: quiet, notifyMode: mode)
        }
        func notices(_ runs: [CompanionAgentInboxRun], notified: Set<String> = [], level: CompanionNotificationLevel = .all) -> [String] {
            CompanionNotificationPlanner.agentRunNotices(
                runs: runs, notified: notified, since: now - 1000, level: level,
                appIsActive: false, displayedSessionId: nil).map(\.id)
        }
        XCTAssertEqual(notices([run("a", "completed"), run("b", "failed")]), ["mokun.run.a", "mokun.run.b"])
        XCTAssertEqual(notices([run("a", "completed", mode: "never")]), [], "never: Results only")
        XCTAssertEqual(notices([run("a", "failed", mode: "never")]), ["mokun.run.a"], "failures always notify")
        XCTAssertEqual(notices([run("a", "completed", mode: "when_result", quiet: true)]), [])
        XCTAssertEqual(notices([run("a", "completed")], notified: ["a"]), [])
        XCTAssertEqual(notices([run("a", "completed", end: now - 5000)]), [], "older than the look-back")
        XCTAssertEqual(notices([run("a", "completed")], level: .important), [])
        XCTAssertEqual(notices([run("a", "cancelled"), run("b", "running")]), [])
    }
    // MARK: Round 3

    func testRunChatsAreRecognisedByTheirSessionOriginNotTheInboxCache() throws {
        let rows = Data(#"""
        [{"id":"quiet","origin":{"agent":"digest","trigger":"schedule"}},
         {"id":"plain"},
         {"id":"odd","origin":"garbage"},
         {"id":"newer","origin":{"agent":"digest","trigger":"carrier-pigeon"}}]
        """#.utf8)
        let sessions = try JSONDecoder().decode([SessionSummary].self, from: rows)
        XCTAssertEqual(sessions.count, 4, "an unreadable origin never drops the row")
        let ids = CompanionNotificationPlanner.runChatIds(sessions: sessions, inbox: ["inbox"])
        XCTAssertEqual(ids, ["quiet", "newer", "inbox"])
        var running = CompanionChatRow(); running.generating = true
        var done = CompanionChatRow(); done.outcome = "completed"
        let ended = CompanionNotificationPlanner.plan(
            previous: snapshot(chats: ["quiet": running]), next: snapshot(chats: ["quiet": done]),
            agentSessionIds: ids, level: .all, appIsActive: false, displayedSessionId: nil, titleOf: { _ in nil })
        XCTAssertTrue(ended.post.isEmpty, "a quiet run is not announced as 'Response ready'")
    }

    func testAgentsAreIdentifiedByProjectAndHandle() throws {
        let status = try JSONDecoder().decode(CompanionAgentsStatus.self, from: Data(#"""
        {"agents":[{"name":"digest","projectId":"p1","paused":true},{"name":"digest","projectId":"p2","paused":false}]}
        """#.utf8))
        XCTAssertEqual(status.entry(for: CompanionAgentSummary(name: "digest", projectId: "p1"))?.paused, true)
        XCTAssertEqual(status.entry(for: CompanionAgentSummary(name: "digest", projectId: "p2"))?.paused, false)
        XCTAssertNil(status.entry(for: CompanionAgentSummary(name: "digest")), "two projects hold that handle: no guess")
        XCTAssertNotEqual(CompanionAgentSummary(name: "digest", projectId: "p1").id, CompanionAgentSummary(name: "digest", projectId: "p2").id)
    }

    func testUnknownRunStatusesAndAskIdsAreKept() throws {
        let run = try JSONDecoder().decode(CompanionAgentInboxRun.self, from: Data(#"{"sessionId":"s","status":"teleported"}"#.utf8))
        XCTAssertEqual(run.status, "teleported")
        XCTAssertTrue(run.hasChat)
        let missing = try JSONDecoder().decode(CompanionAgentInboxRun.self, from: Data(#"{"sessionId":"s"}"#.utf8))
        XCTAssertEqual(missing.status, "unknown")
        let item = try JSONDecoder().decode(CompanionAgentWaiting.self, from: Data(#"{"sessionId":"s","askId":"call-1"}"#.utf8))
        XCTAssertEqual(item.askId, "call-1")
    }

    func testTrustSkipCountAndProblemCodesAreWordedNeverShownRaw() throws {
        let roster = #"{"result":{"success":true,"agents":[{"name":"a","trust":"untrusted","projectId":"p1"},{"name":"b","trust":"changed"},{"name":"c","trust":"trusted"},{"name":"d"}]}}"#
        let agents = try XCTUnwrap(JSONDecoder().decode(
            CompanionAgentsReply<CompanionAgentListResult>.self, from: Data(roster.utf8)).result?.agents)
        XCTAssertEqual(agents.map(\.needsTrust), [true, true, false, false])
        XCTAssertEqual(agents.first?.projectId, "p1", "the summary's own project id addresses a run")

        let state = try decode(#"{"agentsStatus":{"agents":[{"name":"a","projectId":"p1","diagnostics":[{"code":"needs_trust","subject":"a"},{"nope":1}]}]}}"#)
        XCTAssertEqual(state.agentsStatus?.agents.first?.needsTrust, true)
        XCTAssertEqual(state.agentsStatus?.agents.first?.problemCount, 2)

        for code in ["needs_trust", "model_unreachable", "folder_missing", "agent_busy", "missed", "future_code"] {
            XCTAssertFalse(CompanionAgentProblemText.sentence(code: code).contains(code), code)
        }
        XCTAssertFalse(CompanionAgentProblemText.humanize("needs_trust:digest").contains("needs_trust"))
        XCTAssertFalse(CompanionAgentProblemText.humanize("agent_busy").contains("agent_busy"))
        XCTAssertEqual(CompanionAgentProblemText.humanize("Model offline"), "Model offline")

        XCTAssertNil(CompanionAgentProblemText.skipped(nil))
        XCTAssertNil(CompanionAgentProblemText.skipped(1))
        XCTAssertEqual(CompanionAgentProblemText.skipped(12), "Skipped 12\u{00D7}")
        let inbox = #"{"result":{"success":true,"runs":[{"sessionId":"r","status":"skipped","problem":true,"reason":"agent_busy","skipCount":12}]}}"#
        let run = try XCTUnwrap(JSONDecoder().decode(
            CompanionAgentsReply<CompanionAgentInboxResult>.self, from: Data(inbox.utf8)).result?.runs?.first)
        XCTAssertEqual(run.skipCount, 12)
    }

    func testAFailedRunSaysWhyFromTheCodesAPhoneGets() throws {
        let run = try JSONDecoder().decode(CompanionAgentInboxRun.self, from: Data(#"""
        {"sessionId":"r","agent":"digest","title":"Daily digest","status":"blocked","problem":true,"endedAt":1000,
         "reasonCodes":["model_unreachable","folder_missing"]}
        """#.utf8))
        let words = CompanionAgentProblemText.humanize(try XCTUnwrap(run.reason))
        XCTAssertEqual(words, ["model_unreachable", "folder_missing"].map(CompanionAgentProblemText.sentence(code:)).joined(separator: " "))
        let notice = CompanionNotificationPlanner.agentRunNotices(
            runs: [run], notified: [], since: 0, level: .all, appIsActive: false, displayedSessionId: nil).first
        XCTAssertEqual(notice?.body.contains("model_unreachable"), false)
        XCTAssertEqual(notice?.body.hasPrefix(CompanionAgentProblemText.sentence(code: "model_unreachable")), true)
    }
}
