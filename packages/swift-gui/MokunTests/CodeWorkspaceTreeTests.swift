import XCTest
@testable import Mokun

/// The Code sidebar's tree: which workspaces it knows, the order, which chats sit under which, what a row says
/// about its runtime, and how opening a chat reaches the right runtime. All names and paths are invented.
final class CodeWorkspaceTreeTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var nowMillis: TimeInterval { now.timeIntervalSince1970 * 1000 }
    private let seedling = "/Users/alice/Developer/seedling"
    private let kiln = "/Users/alice/Developer/kiln"
    private let harbor = "/Users/alice/Developer/harbor"

    private func chat(_ id: String, in root: String?, ageMinutes: Double = 0, automation: String? = nil) -> SessionSummary {
        SessionSummary(
            id: id, title: id, updatedAt: nowMillis - ageMinutes * 60_000, messageCount: 2, projectName: nil,
            workspaceRoot: root,
            origin: automation.map { SessionRunOrigin(agent: $0, trigger: "schedule", scheduledFor: nil) }
        )
    }

    private func workspace(_ path: String, pinned: Bool = false, opened: TimeInterval? = nil) -> CodeWorkspace {
        CodeWorkspace(
            id: path, name: URL(fileURLWithPath: path).lastPathComponent,
            lastOpened: opened.map { Date(timeIntervalSince1970: $0) }, isPinned: pinned
        )
    }

    // MARK: Known workspaces

    func testKnownWorkspacesAreTheUnionOfOpenedFoldersAndReportedOnes() {
        let known = CodeWorkspaceTree.known(
            recents: [(seedling, "seedling", now)],
            sessions: [chat("a", in: kiln), chat("b", in: seedling), chat("c", in: nil)],
            forgotten: [], pinned: []
        )
        XCTAssertEqual(known.map(\.id), [seedling, kiln])
    }

    func testRemovedWorkspaceStaysGoneEvenWithChats() {
        let known = CodeWorkspaceTree.known(
            recents: [(seedling, "seedling", now)], sessions: [chat("a", in: seedling)],
            forgotten: [seedling], pinned: []
        )
        XCTAssertTrue(known.isEmpty)
    }

    func testMoreThanTenWorkspacesAreKept() {
        let paths = (1...14).map { "/Users/alice/Developer/repo\($0)" }
        let known = CodeWorkspaceTree.known(
            recents: paths.map { ($0, URL(fileURLWithPath: $0).lastPathComponent, now) },
            sessions: [], forgotten: [], pinned: []
        )
        XCTAssertEqual(known.count, 14)
    }

    // MARK: Tree

    func testPinnedLeadThenTheMostRecentlyActiveWhenNothingWasPlaced() {
        let tree = CodeWorkspaceTree.build(
            workspaces: [workspace(kiln), workspace(harbor, pinned: true), workspace(seedling)],
            sessions: [chat("k", in: kiln, ageMinutes: 5), chat("s", in: seedling, ageMinutes: 90), chat("h", in: harbor, ageMinutes: 600)]
        )
        XCTAssertEqual(tree.projects.map(\.id), [harbor, kiln, seedling])
    }

    func testTheUsersOrderLeadsInsideEachGroupAndUnplacedOnesFollowByRecency() {
        let more = "/Users/alice/Developer/quarry"
        let known = CodeWorkspaceTree.known(
            recents: [(kiln, "kiln", now), (seedling, "seedling", now), (harbor, "harbor", now), (more, "quarry", now)],
            sessions: [chat("q", in: more, ageMinutes: 1), chat("k", in: kiln, ageMinutes: 500)],
            forgotten: [], pinned: [harbor],
            placement: [seedling, kiln]
        )
        let tree = CodeWorkspaceTree.build(workspaces: known, sessions: [chat("q", in: more, ageMinutes: 1), chat("k", in: kiln, ageMinutes: 500)])
        XCTAssertEqual(tree.projects.map(\.id), [harbor, seedling, kiln, more], "pinned group first; placed in their order; unplaced after")
    }

    @MainActor
    func testRecentsStoreKeepsTheOrderAndPutsANewlyOpenedWorkspaceFirst() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "mokun.order.\(UUID().uuidString)"))
        let store = RecentProjectsStore(defaults: defaults)
        store.setOrder([seedling, kiln, seedling])
        XCTAssertEqual(store.order, [seedling, kiln], "a repeated path counts once")
        XCTAssertEqual(RecentProjectsStore(defaults: defaults).order, [seedling, kiln], "stored across launches")
        let opened = URL(fileURLWithPath: NSTemporaryDirectory())
        store.add(opened)
        XCTAssertEqual(store.order.first, SessionListCatalog.standardizedRoot(opened.path))
        store.forget(path: kiln)
        XCTAssertFalse(store.order.contains(kiln))
    }

    func testChatsGroupUnderTheirWorkspaceIncludingFoldedRuns() {
        let tree = CodeWorkspaceTree.build(
            workspaces: [workspace(seedling), workspace(kiln)],
            sessions: [
                chat("s1", in: seedling, ageMinutes: 1), chat("r1", in: seedling, ageMinutes: 10, automation: "nightly"),
                chat("r2", in: seedling, ageMinutes: 20, automation: "nightly"), chat("k1", in: kiln, ageMinutes: 2)
            ]
        )
        XCTAssertEqual(tree.sessions(ofProject: seedling).count, 3)
        let items = tree.items(ofProject: seedling)
        XCTAssertEqual(items.count, 2, "the two runs fold into one row")
        XCTAssertEqual(tree.projectId(containing: "k1"), kiln)
    }

    func testChatCutOffKeepsTheOpenChatVisible() {
        let sessions = (1...12).map { chat("c\($0)", in: seedling, ageMinutes: Double($0)) }
        let tree = CodeWorkspaceTree.build(workspaces: [workspace(seedling)], sessions: sessions)
        let cut = ProjectTreeCut.visibleItems(tree.items(ofProject: seedling), showsAll: false, openSessionId: "c11")
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleChatLimit + 1)
        XCTAssertEqual(cut.hidden, 12 - cut.visible.count)
    }

    func testProjectCutOffIsTheSameAsChats() {
        let spaces = (1...8).map { workspace("/Users/alice/Developer/repo\($0)") }
        let tree = CodeWorkspaceTree.build(workspaces: spaces, sessions: [])
        let cut = tree.visibleProjects(showsAll: false, openProjectId: nil)
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleProjectLimit)
        XCTAssertEqual(cut.hidden, 3)
    }

    func testDisplayColorIsStablePerName() {
        XCTAssertEqual(CodeWorkspaceTree.displayColorId(forName: "seedling"), CodeWorkspaceTree.displayColorId(forName: "seedling"))
        XCTAssertTrue(ProjectPalette.colors.map(\.id).contains(CodeWorkspaceTree.displayColorId(forName: "kiln")))
    }

    // MARK: State and attention

    func testStateIsAsleepWithoutAPooledRuntime() {
        XCTAssertEqual(CodeWorkspaceState.make(pooled: false, working: true), .asleep)
        XCTAssertEqual(CodeWorkspaceState.make(pooled: true, working: false), .ready)
        XCTAssertEqual(CodeWorkspaceState.make(pooled: true, working: true), .working)
    }

    @MainActor
    func testStateOfAnotherWorkspaceComesFromTheBusyProbe() {
        let model = CodeWorkspaceModel()
        let pooled: Set<String> = [seedling, kiln]
        XCTAssertEqual(model.state(root: kiln, activeRoot: seedling, pooledRoots: pooled, activeIsWorking: true), .ready)
        XCTAssertEqual(model.state(root: seedling, activeRoot: seedling, pooledRoots: pooled, activeIsWorking: true), .working)
        XCTAssertEqual(model.state(root: harbor, activeRoot: seedling, pooledRoots: pooled, activeIsWorking: true), .asleep)
    }

    func testAttentionCountsTheWorkspaceChatsLikeAChatProject() {
        let tree = CodeWorkspaceTree.build(
            workspaces: [workspace(seedling)],
            sessions: [chat("a", in: seedling), chat("b", in: seedling), chat("c", in: seedling)]
        )
        let attention = ProjectAttention.make(
            sessions: tree.sessions(ofProject: seedling),
            activity: ["a": SessionActivity(status: .running, generating: true), "b": SessionActivity(status: .waitingInput, pendingUserInput: true)],
            unseen: ["c"], openSessionId: nil
        )
        XCTAssertEqual(attention.running, 1)
        XCTAssertEqual(attention.needsYou, 1)
        XCTAssertTrue(attention.hasUnseenResult)
    }

    // MARK: Sleep

    func testPutToSleepIsRefusedWhileAChatIsWorking() {
        func verdict(_ root: String, active: Bool = false, busy: Set<String> = []) -> CodeSleepVerdict {
            CodeSleepVerdict.make(root: root, activeRoot: seedling, pooledRoots: [seedling, kiln], activeIsWorking: active, busyRoots: busy)
        }
        XCTAssertEqual(verdict(seedling), .allowed)
        XCTAssertEqual(verdict(seedling, active: true), .working)
        XCTAssertEqual(verdict(kiln, busy: [kiln]), .working)
        XCTAssertEqual(verdict(kiln, active: true), .allowed, "the attached runtime's activity is not the other one's")
        XCTAssertEqual(verdict(harbor), .alreadyAsleep)
        XCTAssertNotNil(CodeSleepVerdict.working.disabledReason)
    }

    func testTheRuntimesOwnAnswerDecidesAtTheClick() {
        XCTAssertEqual(CodeSleepVerdict.allowed.confirmed(runtimeBusy: false), .allowed)
        XCTAssertEqual(CodeSleepVerdict.allowed.confirmed(runtimeBusy: true), .working, "work no chat row shows")
        XCTAssertEqual(CodeSleepVerdict.allowed.confirmed(runtimeBusy: nil), .working, "no answer is not idle")
        XCTAssertEqual(CodeSleepVerdict.terminalRunning.confirmed(runtimeBusy: false), .terminalRunning)
        XCTAssertEqual(CodeSleepVerdict.alreadyAsleep.confirmed(runtimeBusy: true), .alreadyAsleep)
    }

    // MARK: Routing

    func testRoutePlan() {
        let pooled: Set<String> = [seedling, kiln]
        XCTAssertEqual(CodeChatRoute.plan(sessionRoot: seedling, activeRoot: seedling, pooledRoots: pooled), .focusHere)
        XCTAssertEqual(CodeChatRoute.plan(sessionRoot: nil, activeRoot: seedling, pooledRoots: pooled), .focusHere)
        XCTAssertEqual(CodeChatRoute.plan(sessionRoot: kiln, activeRoot: seedling, pooledRoots: pooled), .attach)
        XCTAssertEqual(CodeChatRoute.plan(sessionRoot: harbor, activeRoot: seedling, pooledRoots: pooled), .peekThenStart)
    }

    @MainActor
    private final class Recorder {
        var log: [String] = []
        var connects = true
        var switches = true

        func steps() -> CodeChatSteps {
            CodeChatSteps(
                focusHere: { [self] id in log.append("focus \(id)") },
                attach: { [self] root in log.append("attach \(root)") },
                showPeek: { [self] id, name in log.append("peek \(id) \(name)") },
                launch: { [self] root in log.append("launch \(root)") },
                awaitConnected: { [self] root in log.append("connected \(root)"); return connects },
                switchSession: { [self] id in log.append("switch \(id)"); return switches },
                finishStarting: { [self] in log.append("finish") }
            )
        }
    }

    @MainActor
    private func open(_ root: String?, recorder: Recorder, pooled: Set<String>) async -> Bool {
        await CodeChatOpener.open(
            sessionId: "chat", sessionRoot: root, workspaceName: "name", activeRoot: seedling, pooledRoots: pooled,
            steps: recorder.steps()
        )
    }

    @MainActor
    func testAChatOfTheOpenWorkspaceIsFocusedOnTheCurrentRuntime() async {
        let recorder = Recorder()
        let opened = await open(seedling, recorder: recorder, pooled: [seedling])
        XCTAssertTrue(opened)
        XCTAssertEqual(recorder.log, ["focus chat"])
    }

    @MainActor
    func testAPooledWorkspacesChatAttachesBeforeItIsSwitched() async {
        let recorder = Recorder()
        let opened = await open(kiln, recorder: recorder, pooled: [seedling, kiln])
        XCTAssertTrue(opened)
        XCTAssertEqual(recorder.log, ["attach \(kiln)", "connected \(kiln)", "switch chat"])
    }

    @MainActor
    func testASleepingWorkspacesChatShowsItReadOnlyThenStartsAndSwitches() async {
        let recorder = Recorder()
        let opened = await open(harbor, recorder: recorder, pooled: [seedling])
        XCTAssertTrue(opened)
        XCTAssertEqual(
            recorder.log, ["peek chat name", "launch \(harbor)", "connected \(harbor)", "switch chat", "finish"]
        )
    }

    @MainActor
    func testAForeignChatIsNeverSwitchedOnTheCurrentRuntime() async {
        for pooled: Set<String> in [[seedling], [seedling, kiln]] {
            let recorder = Recorder()
            recorder.connects = false
            let opened = await open(kiln, recorder: recorder, pooled: pooled)
            XCTAssertFalse(opened)
            XCTAssertFalse(recorder.log.contains("switch chat"), "no switch before the workspace's own runtime is attached")
            XCTAssertFalse(recorder.log.contains("focus chat"))
        }
    }

    @MainActor
    func testTheStartingStateEndsEvenWhenTheRuntimeNeverConnects() async {
        let recorder = Recorder()
        recorder.connects = false
        _ = await open(harbor, recorder: recorder, pooled: [seedling])
        XCTAssertEqual(recorder.log.last, "finish")
    }

    // MARK: Home scope

    func testHomeScopeNamesWhichRuntimeThePanesTalkTo() {
        let pooled: Set<String> = [seedling, kiln]
        XCTAssertEqual(CodeHomeScope.make(root: seedling, activeRoot: seedling, isConnected: true, pooledRoots: pooled), .attached)
        XCTAssertEqual(CodeHomeScope.make(root: kiln, activeRoot: seedling, isConnected: true, pooledRoots: pooled), .attaching)
        XCTAssertEqual(CodeHomeScope.make(root: harbor, activeRoot: seedling, isConnected: true, pooledRoots: pooled), .asleep)
        XCTAssertEqual(CodeHomeScope.make(root: seedling, activeRoot: seedling, isConnected: false, pooledRoots: pooled), .attaching)
    }

    func testGlanceCountsOnlyWhatTheAttachedRuntimeKnows() {
        let asleep = CodeProjectHomeGlance.make(instructionFile: "AGENTS.md", memoryCount: nil, status: nil)
        XCTAssertEqual(asleep.instructionFile, "AGENTS.md")
        XCTAssertNil(asleep.memoryCount)
        XCTAssertNil(asleep.indexState)
        XCTAssertNil(asleep.linkedFolderCount)
        XCTAssertEqual(asleep.facts, [], "an asleep workspace shows no empty rows")
        let attached = CodeProjectHomeGlance(instructionFile: nil, memoryCount: 0, indexState: .files(12), linkedFolderCount: 2)
        XCTAssertEqual(attached.facts, [.index(.files(12)), .linkedFolders(2)])
    }

    func testHomeTabsAndSectionsByKind() {
        XCTAssertEqual(ProjectHomeTab.tabs(for: .code), [.chats, .changes, .knowledge, .settings])
        XCTAssertEqual(ProjectHomeTab.tabs(for: .chat), [.chats, .files, .knowledge, .settings])
        XCTAssertEqual(ProjectHomeTab.settings.sections(for: .code), [.general, .mcp, .skills, .hooks, .memorySearch, .shell])
        XCTAssertEqual(ProjectHomeSection.section(for: .hooks, kind: .code), .hooks)
        for kind in [ProjectKind.code, .chat] {
            XCTAssertEqual(ProjectHomeSection.section(for: .security, kind: kind), .shell)
        }
        XCTAssertEqual(ProjectHomeSection.section(for: .docsync, kind: .code), .memorySearch, "library docs are part of search")
    }

    // MARK: Client-side marks

    @MainActor
    func testForgetPinAndReopenOnTheRecentsStore() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "mokun-tests-\(UUID().uuidString)"))
        let store = RecentProjectsStore(defaults: defaults)
        store.setPinned(seedling, true)
        XCTAssertTrue(store.pinned.contains(seedling))
        store.forget(path: seedling)
        XCTAssertTrue(store.forgotten.contains(seedling))
        XCTAssertFalse(store.pinned.contains(seedling), "a forgotten workspace loses its pin")
        store.add(URL(fileURLWithPath: NSTemporaryDirectory()))
        XCTAssertEqual(RecentProjectsStore(defaults: defaults).forgotten, [seedling], "kept across launches")
    }

    @MainActor
    func testTheRecentsStoreNoLongerCapsAtTen() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "mokun-tests-\(UUID().uuidString)"))
        let store = RecentProjectsStore(defaults: defaults)
        for index in 1...14 { store.add(URL(fileURLWithPath: "/tmp/mokun-recents-\(index)")) }
        XCTAssertEqual(store.projects.count, 14)
    }
}
