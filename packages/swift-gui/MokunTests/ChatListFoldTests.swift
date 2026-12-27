import XCTest
@testable import Mokun

/// Automation runs in the Chat sidebar's lists: runs of one automation fold into one item wherever they sit, a
/// single run stays a chat, the open chat's run is never hidden, and the fold counts as one row. All data is invented.
final class ChatListFoldTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var nowMillis: TimeInterval { now.timeIntervalSince1970 * 1000 }

    private func chat(
        _ id: String, agent: String? = nil, in projectId: String = "alpha", ageMinutes: Double = 0, pinned: Bool = false
    ) -> SessionSummary {
        SessionSummary(
            id: id, title: id, updatedAt: nowMillis - ageMinutes * 60_000, messageCount: 2, projectName: nil,
            workspaceRoot: nil, pinnedAt: pinned ? 1 : nil,
            origin: agent.map { SessionRunOrigin(agent: $0, trigger: "schedule", scheduledFor: nil) },
            projectId: projectId
        )
    }

    private func project(_ id: String) -> ChatProject {
        ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: nil, pinned: nil,
            rootPath: "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: []
        )
    }

    private func tree(_ sessions: [SessionSummary]) -> ChatProjectTree {
        ChatProjectTree.build(
            sessions: sessions, projects: [project("alpha"), ChatProject.sharedChatPlaceholder(rootPath: "/Users/alice/Chat Workspace")]
        )
    }

    private func ids(_ items: [ChatListItem]) -> [String] {
        items.map {
            switch $0 {
            case .chat(let session): return session.id
            case .runs(let runs): return "runs(\(runs.name):" + runs.sessions.map(\.id).joined(separator: ",") + ")"
            }
        }
    }

    // MARK: Grouping

    func testRunsOfOneAutomationFoldAcrossOtherChats() {
        let items = tree([
            chat("r1", agent: "Weekly digest", ageMinutes: 1), chat("c1", ageMinutes: 2),
            chat("r2", agent: "Weekly digest", ageMinutes: 3), chat("c2", ageMinutes: 4),
            chat("r3", agent: "Weekly digest", ageMinutes: 5)
        ]).items(ofProject: "alpha")
        XCTAssertEqual(ids(items), ["runs(Weekly digest:r1,r2,r3)", "c1", "c2"])
    }

    func testASingleRunStaysAChatRow() {
        let items = tree([chat("r1", agent: "Weekly digest"), chat("c1", ageMinutes: 2)]).items(ofProject: "alpha")
        XCTAssertEqual(ids(items), ["r1", "c1"])
    }

    func testTwoAutomationsFoldSeparatelyInTheOrderOfTheirNewestRun() {
        let items = tree([
            chat("a1", agent: "Inbox sweep", ageMinutes: 1), chat("b1", agent: "Weekly digest", ageMinutes: 2),
            chat("a2", agent: "Inbox sweep", ageMinutes: 3), chat("b2", agent: "Weekly digest", ageMinutes: 4)
        ]).items(ofProject: "alpha")
        XCTAssertEqual(ids(items), ["runs(Inbox sweep:a1,a2)", "runs(Weekly digest:b1,b2)"])
    }

    func testTheSameAutomationInTwoProjectsFoldsPerProject() {
        let beta = [chat("x1", agent: "Weekly digest", in: "beta"), chat("x2", agent: "Weekly digest", in: "beta", ageMinutes: 2)]
        let both = ChatProjectTree.build(
            sessions: [chat("r1", agent: "Weekly digest")] + beta,
            projects: [project("alpha"), project("beta")]
        )
        XCTAssertEqual(ids(both.items(ofProject: "alpha")), ["r1"])
        XCTAssertEqual(ids(both.items(ofProject: "beta")), ["runs(Weekly digest:x1,x2)"])
    }

    func testRunsInsideAFoldAreNewestFirstEvenWhenOnePinnedLeadsTheList() {
        let items = tree([
            chat("old", agent: "Weekly digest", ageMinutes: 90, pinned: true),
            chat("new", agent: "Weekly digest", ageMinutes: 1),
            chat("mid", agent: "Weekly digest", ageMinutes: 30)
        ]).items(ofProject: "alpha")
        XCTAssertEqual(ids(items), ["runs(Weekly digest:new,mid,old)"])
    }

    func testAChatThePersonStartedIsNeverFolded() {
        let items = tree([chat("c1"), chat("c2", ageMinutes: 1), chat("c3", ageMinutes: 2)]).items(ofProject: "alpha")
        XCTAssertEqual(ids(items), ["c1", "c2", "c3"])
    }

    func testTheSharedSpaceFoldsAnAutomationIntoOneRow() {
        let sessions = [
            chat("r1", agent: "Weekly digest", in: "default-chat", ageMinutes: 1),
            chat("r2", agent: "Weekly digest", in: "default-chat", ageMinutes: 60 * 24 * 3),
            chat("c1", in: "default-chat", ageMinutes: 60 * 24 * 3 + 5)
        ]
        XCTAssertEqual(ids(tree(sessions).sharedItems), ["runs(Weekly digest:r1,r2)", "c1"])
    }

    // MARK: Cut-off

    func testAFoldCountsAsOneRowForTheCutOff() {
        let runs = (1...6).map { chat("r\($0)", agent: "Weekly digest", ageMinutes: Double($0)) }
        let chats = (1...9).map { chat("c\($0)", ageMinutes: 10 + Double($0)) }
        let items = tree(runs + chats).items(ofProject: "alpha")
        XCTAssertEqual(items.count, 10)
        let cut = ProjectTreeCut.visibleItems(items, showsAll: false, openSessionId: nil)
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleChatLimit)
        XCTAssertEqual(cut.hidden, 2)
    }

    func testTheOpenChatsRunKeepsItsFoldVisibleBeyondTheCutOff() {
        let chats = (1...9).map { chat("c\($0)", ageMinutes: Double($0)) }
        let runs = [chat("r1", agent: "Weekly digest", ageMinutes: 100), chat("r2", agent: "Weekly digest", ageMinutes: 101)]
        let items = tree(chats + runs).items(ofProject: "alpha")
        let cut = ProjectTreeCut.visibleItems(items, showsAll: false, openSessionId: "r2")
        XCTAssertTrue(cut.visible.contains { $0.contains("r2") })
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleChatLimit + 1)
        XCTAssertEqual(cut.hidden, 1)
    }

    // MARK: Folding state

    @MainActor
    func testAFoldOpensOnClickAndStaysOpenWhileItHoldsTheOpenChat() {
        let runs = tree([chat("r1", agent: "Weekly digest"), chat("r2", agent: "Weekly digest", ageMinutes: 2)])
        guard case .runs(let fold)? = runs.items(ofProject: "alpha").first else { return XCTFail("expected a fold") }
        let disclosure = ProjectTreeDisclosure(defaults: InMemoryDefaults())
        XCTAssertFalse(disclosure.isFoldOpen(fold, openSessionId: "elsewhere"))
        disclosure.toggleFold(fold.id)
        XCTAssertTrue(disclosure.isFoldOpen(fold, openSessionId: "elsewhere"))
        disclosure.toggleFold(fold.id)
        XCTAssertFalse(disclosure.isFoldOpen(fold, openSessionId: nil))
        XCTAssertTrue(disclosure.isFoldOpen(fold, openSessionId: "r2"))
    }

    @MainActor
    func testFoldStateIsNotKeptAcrossLaunches() {
        let defaults = InMemoryDefaults()
        let first = ProjectTreeDisclosure(defaults: defaults)
        first.toggleFold("alpha/Weekly digest")
        let second = ProjectTreeDisclosure(defaults: defaults)
        XCTAssertTrue(second.openFolds.isEmpty)
    }

    // MARK: Attention

    func testTheProjectsAttentionStillCountsRunsInsideFolds() {
        let t = tree([
            chat("r1", agent: "Weekly digest", ageMinutes: 1), chat("r2", agent: "Weekly digest", ageMinutes: 2),
            chat("r3", agent: "Weekly digest", ageMinutes: 3)
        ])
        let node = try! XCTUnwrap(t.projects.first)
        XCTAssertEqual(t.items(ofProject: "alpha").count, 1)
        let attention = ProjectAttention.make(
            sessions: node.sessions,
            activity: ["r3": SessionActivity(status: .waitingInput, phase: "waiting", pendingUserInput: true), "r2": SessionActivity(status: .running, generating: true, phase: "generating")],
            unseen: ["r1"], openSessionId: nil
        )
        XCTAssertEqual(attention.needsYou, 1)
        XCTAssertEqual(attention.running, 1)
        XCTAssertTrue(attention.hasUnseenResult)
    }

    // MARK: Fold mark

    private func runs(_ ids: [String]) -> AutomationRuns {
        let sessions = ids.enumerated().map { chat($0.element, agent: "Weekly digest", ageMinutes: Double($0.offset)) }
        return AutomationRuns(id: "alpha/Weekly digest", name: "Weekly digest", sessions: sessions)
    }

    private func mark(
        _ ids: [String], _ activity: [String: SessionActivity], unseen: Set<String> = [], open: String? = nil
    ) -> AutomationFoldMark {
        runs(ids).mark(activity: activity, unseen: unseen, openSessionId: open)
    }

    func testAnOlderRunWaitingForTheUserMarksTheFold() {
        let waiting = SessionActivity(status: .waitingPermission, pendingPermission: true)
        let result = mark(["new", "old"], ["new": SessionActivity(status: .running, generating: true), "old": waiting])
        XCTAssertEqual(result.status, .needsApproval)
        XCTAssertEqual(mark(["new", "old"], ["old": SessionActivity(status: .waitingInput, pendingUserInput: true)]).status, .needsInput)
    }

    func testTheFoldMarkFollowsTheOrderWaitingFailedRunningFinishedNone() {
        let failed = SessionActivity(status: .failed, error: "Provider unreachable")
        let running = SessionActivity(status: .running, generating: true)
        XCTAssertEqual(mark(["a", "b"], ["a": running, "b": failed]).status, .failed("Provider unreachable"))
        XCTAssertEqual(mark(["a", "b"], ["a": SessionActivity(), "b": running], unseen: ["a"]).status, .running)
        let finished = mark(["a", "b"], [:], unseen: ["b"])
        XCTAssertEqual(finished, AutomationFoldMark(status: .idle, isDone: true))
        XCTAssertEqual(mark(["a", "b"], [:]), AutomationFoldMark())
    }

    func testTheNewerRunWinsATieAndTheOpenRunIsNeverUnseen() {
        let two = ["a": SessionActivity(status: .running, generating: true), "b": SessionActivity(status: .running, generating: true)]
        XCTAssertEqual(mark(["a", "b"], two).status, .running)
        let open = mark(["a", "b"], [:], unseen: ["a", "b"], open: "a")
        XCTAssertTrue(open.isDone, "the other run is still unseen")
        XCTAssertEqual(mark(["a"], [:], unseen: ["a"], open: "a"), AutomationFoldMark())
    }

    // MARK: Shared fixture (contracts/automation-fold-rank.json, also read by Tauri)

    private struct RankContract: Decodable {
        struct Run: Decodable {
            let id: String
            let status: String
            var unseen: Bool?
        }
        struct Example: Decodable {
            let name: String
            let runs: [Run]
            var openRun: String?
            let shown: String
        }
        let order: [[String]]
        let examples: [Example]
    }

    private func rankContract() throws -> RankContract {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/automation-fold-rank.json"))
        return try JSONDecoder().decode(RankContract.self, from: data)
    }

    /// The contract's word for what the fold of `entries` (newest first) shows.
    private func shown(_ entries: [RankContract.Run], open: String? = nil) throws -> String {
        var activity: [String: SessionActivity] = [:]
        for entry in entries {
            // `done` is an idle run the runtime lists as unseen.
            let word = entry.status == "done" ? "idle" : entry.status
            activity[entry.id] = SessionActivity(status: try XCTUnwrap(SessionActivityStatus(rawValue: word), word))
        }
        let unseen = Set(entries.filter { $0.unseen == true || $0.status == "done" }.map(\.id))
        let result = mark(entries.map(\.id), activity, unseen: unseen, open: open)
        switch result.status {
        case .needsApproval: return "waiting_permission"
        case .needsInput: return "waiting_input"
        case .failed: return "failed"
        case .running: return "running"
        case .idle: return result.isDone ? "done" : "idle"
        }
    }

    func testTheFoldShowsWhatTheContractExamplesExpect() throws {
        let contract = try rankContract()
        XCTAssertFalse(contract.examples.isEmpty)
        for example in contract.examples {
            XCTAssertEqual(try shown(example.runs, open: example.openRun), example.shown, example.name)
        }
    }

    func testAHigherTierOfTheContractAlwaysWinsWhicheverRunIsNewer() throws {
        let order = try rankContract().order
        for (index, tier) in order.enumerated() {
            for high in tier {
                for low in order.dropFirst(index + 1).joined() {
                    for (first, second) in [(high, low), (low, high)] {
                        let entries = [RankContract.Run(id: "a", status: first), RankContract.Run(id: "b", status: second)]
                        XCTAssertEqual(try shown(entries), high, "\(first) over \(second)")
                    }
                }
            }
        }
    }
}
