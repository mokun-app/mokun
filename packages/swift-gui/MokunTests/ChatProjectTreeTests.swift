import XCTest
@testable import Mokun

/// The Chat sidebar's tree: which chats sit under which project, the order and cut-offs, and what a
/// collapsed project says about its chats. All data is invented.
final class ChatProjectTreeTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)
    private var nowMillis: TimeInterval { now.timeIntervalSince1970 * 1000 }

    private func project(
        _ id: String, pinned: Bool = false, updatedAt: TimeInterval = 1, root: String? = nil, design: Bool = false
    ) -> ChatProject {
        ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: nil, pinned: pinned ? true : nil,
            rootPath: root ?? "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: updatedAt,
            documents: [], readOnlyPaths: [], design: design ? ChatProjectDesign(outputType: "deck") : nil
        )
    }

    private func chat(
        _ id: String, in projectId: String?, ageMinutes: Double = 0, pinned: Bool = false, root: String? = nil
    ) -> SessionSummary {
        SessionSummary(
            id: id, title: id, updatedAt: nowMillis - ageMinutes * 60_000, messageCount: 2, projectName: nil,
            workspaceRoot: root, pinnedAt: pinned ? 1 : nil, projectId: projectId
        )
    }

    private func build(_ sessions: [SessionSummary], _ projects: [ChatProject]) -> ChatProjectTree {
        ChatProjectTree.build(sessions: sessions, projects: projects)
    }

    private let shared = ChatProject.sharedChatPlaceholder(rootPath: "/Users/alice/Chat Workspace")

    // MARK: Grouping

    func testChatsGroupByProjectAndTheSharedSpaceIsNoProjectRow() {
        let tree = build(
            [chat("a1", in: "alpha"), chat("b1", in: "beta"), chat("s1", in: "default-chat"), chat("a2", in: "alpha", ageMinutes: 5)],
            [project("alpha"), project("beta"), shared]
        )
        XCTAssertEqual(tree.projects.map(\.id), ["alpha", "beta"])
        XCTAssertEqual(tree.projects.first { $0.id == "alpha" }?.sessions.map(\.id), ["a1", "a2"])
        XCTAssertEqual(tree.shared.map(\.id), ["s1"])
        XCTAssertEqual(tree.sharedCount, 1)
    }

    func testAProjectWithoutChatsStillHasARow() {
        let tree = build([], [project("alpha"), shared])
        XCTAssertEqual(tree.projects.map(\.id), ["alpha"])
        XCTAssertTrue(tree.projects[0].sessions.isEmpty)
    }

    func testAnArchivedProjectAndItsChatsAreNotInTheTree() {
        var archived = project("beta")
        archived.archived = true
        let tree = build(
            [chat("a1", in: "alpha"), chat("b1", in: "beta"), chat("b2", in: nil, root: archived.rootPath)],
            [project("alpha"), archived, shared]
        )
        XCTAssertEqual(tree.projects.map(\.id), ["alpha"])
        XCTAssertNil(tree.projectId(containing: "b1"), "a stale row of an archived project does not bring its project back")
        XCTAssertNil(tree.session(id: "b2"))
    }

    func testDesignProjectsNeverAppear() {
        let tree = build([chat("d1", in: "deck")], [project("alpha"), project("deck", design: true), shared])
        XCTAssertEqual(tree.projects.map(\.id), ["alpha"])
    }

    func testARowWithoutProjectIdFallsBackToTheFolderThatHoldsIt() {
        let tree = build(
            [chat("a1", in: nil, root: "/Users/alice/Projects/alpha/"), chat("s1", in: nil, root: nil)],
            [project("alpha"), shared]
        )
        XCTAssertEqual(tree.projects.first?.sessions.map(\.id), ["a1"])
        XCTAssertEqual(tree.shared.map(\.id), ["s1"], "a row with no folder is a shared-space chat")
    }

    func testARowOfAProjectTheListingDoesNotKnowIsNotShownAtAll() {
        let ghost = SessionSummary(
            id: "g1", title: "g1", updatedAt: nowMillis, messageCount: 2, projectName: "Ghost Idea",
            workspaceRoot: "/Users/alice/Projects/ghost", projectId: "ghost-2be25e"
        )
        let tree = build([ghost, chat("s1", in: "default-chat")], [project("alpha"), shared])
        XCTAssertEqual(tree.projects.map(\.id), ["alpha"], "no project row is minted from a session row")
        XCTAssertNil(tree.session(id: "g1"))
        XCTAssertEqual(tree.shared.map(\.id), ["s1"], "the runtime, not the tree, decides it is a loose chat")
        XCTAssertEqual(tree.sharedCount, 1)
    }

    func testTheSharedSpaceIsOneListWithPinnedFirst() {
        let tree = build(
            [chat("old", in: "default-chat", ageMinutes: 60 * 24 * 20), chat("new", in: "default-chat"), chat("pin", in: "default-chat", ageMinutes: 90, pinned: true)],
            [shared]
        )
        XCTAssertEqual(tree.shared.map(\.id), ["pin", "new", "old"])
    }

    // MARK: Order

    /// The runtime lists projects in display order (pinned group, then the user's order); the tree keeps it and
    /// never sorts them again by activity.
    func testProjectsKeepTheRuntimesOrderWhateverTheirActivity() {
        let tree = build(
            [chat("c1", in: "calm", ageMinutes: 1), chat("q1", in: "quiet", ageMinutes: 300), chat("p1", in: "pinned", ageMinutes: 9000)],
            [project("pinned", pinned: true), project("quiet"), project("calm"), shared]
        )
        XCTAssertEqual(tree.projects.map(\.id), ["pinned", "quiet", "calm"])
    }

    func testPlacingPutsTheNamedProjectsFirstAndKeepsTheRest() {
        var first = project("first"), second = project("second")
        first.order = 1
        second.order = 0
        let placed = ChatProjectStore.placing(["first", "second"], in: [second, first, shared])
        XCTAssertEqual(placed.map(\.id), ["first", "second", ChatProject.sharedChatId], "named ids lead, the rest keep their place")
    }

    // MARK: Cut-offs

    private func manyProjects(_ count: Int) -> ChatProjectTree {
        let projects = (1...count).map { project("p\($0)", updatedAt: nowMillis - Double($0)) }  // runtime order
        return build([], projects + [shared])
    }

    func testOnlyTheFirstFewProjectsShowAndTheRestIsOneShowMore() {
        let tree = manyProjects(9)
        let cut = tree.visibleProjects(showsAll: false, openProjectId: nil)
        XCTAssertEqual(cut.visible.map(\.id), ["p1", "p2", "p3", "p4", "p5"])
        XCTAssertEqual(cut.hidden, 4)
        XCTAssertEqual(tree.visibleProjects(showsAll: true, openProjectId: nil).visible.count, 9)
        XCTAssertEqual(manyProjects(5).visibleProjects(showsAll: false, openProjectId: nil).hidden, 0)
    }

    func testTheOpenChatsProjectIsNeverHiddenBehindShowMore() {
        let cut = manyProjects(9).visibleProjects(showsAll: false, openProjectId: "p8")
        XCTAssertEqual(cut.visible.map(\.id), ["p1", "p2", "p3", "p4", "p5", "p8"])
        XCTAssertEqual(cut.hidden, 3)
    }

    func testAnExpandedProjectCutsItsChatsButKeepsTheOpenOne() {
        let rows = (1...12).map { chat("c\($0)", in: "alpha", ageMinutes: Double($0)) }
        let items = ChatListFold.items(rows, scope: "alpha")
        let cut = ProjectTreeCut.visibleItems(items, showsAll: false, openSessionId: "c11")
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleChatLimit + 1)
        XCTAssertTrue(cut.visible.contains { $0.contains("c11") })
        XCTAssertEqual(cut.hidden, 3)
        XCTAssertEqual(ProjectTreeCut.visibleItems(items, showsAll: true, openSessionId: nil).hidden, 0)
    }

    // MARK: Lookup

    func testTheTreeFindsTheProjectOfAChat() {
        let tree = build([chat("a1", in: "alpha"), chat("s1", in: "default-chat")], [project("alpha"), shared])
        XCTAssertEqual(tree.projectId(containing: "a1"), "alpha")
        XCTAssertEqual(tree.projectId(containing: "s1"), ChatProject.sharedChatId)
        XCTAssertNil(tree.projectId(containing: "missing"))
        XCTAssertNil(tree.projectId(containing: nil))
        XCTAssertEqual(tree.session(id: "a1")?.id, "a1")
    }

    // MARK: Attention

    private func activity(_ states: [String: SessionActivity]) -> [String: SessionActivity] { states }

    func testAttentionCountsWaitingRunningAndUnseenResults() {
        let rows = ["a", "b", "c", "d", "e"].map { chat($0, in: "alpha") }
        let result = ProjectAttention.make(
            sessions: rows,
            activity: activity([
                "a": SessionActivity(status: .running, generating: true),
                "b": SessionActivity(status: .waitingPermission, generating: true, pendingPermission: true),
                "c": SessionActivity(status: .waitingInput, pendingUserInput: true),
                "d": SessionActivity(status: .failed, error: "boom")
            ]),
            unseen: ["e"],
            openSessionId: nil
        )
        XCTAssertEqual(result.running, 1)
        XCTAssertEqual(result.needsYou, 2, "approval and question both wait on the user")
        XCTAssertTrue(result.hasUnseenResult)
        XCTAssertFalse(result.isQuiet)
    }

    func testTheOpenChatsFinishedRunIsNotUnseenAndAFailureIsNoAttention() {
        let result = ProjectAttention.make(
            sessions: [chat("a", in: "alpha"), chat("d", in: "alpha")],
            activity: activity(["d": SessionActivity(status: .failed, error: "boom")]),
            unseen: ["a"],
            openSessionId: "a"
        )
        XCTAssertTrue(result.isQuiet)
    }

    func testAChatRunningInTheBackgroundOfAnotherProjectMarksOnlyItsOwnProject() {
        let rows = [chat("a1", in: "alpha"), chat("b1", in: "beta")]
        let states = activity(["b1": SessionActivity(status: .running, generating: true)])
        let tree = build(rows, [project("alpha"), project("beta"), shared])
        let result = tree.projects.map {
            ($0.id, ProjectAttention.make(sessions: $0.sessions, activity: states, unseen: [], openSessionId: "a1").running)
        }
        XCTAssertEqual(result.first { $0.0 == "alpha" }?.1, 0)
        XCTAssertEqual(result.first { $0.0 == "beta" }?.1, 1)
    }

    // MARK: Live row and the Code tab

    func testTheLiveChatNotYetListedJoinsItsProjectAndArchivedChatsStayOut() {
        let inputs = SessionListCatalog.Inputs(
            workspaceRoot: "/Users/alice/Projects/alpha", liveSessionId: "live", liveLatestUserTurnMillis: nowMillis,
            liveHasRealContent: true
        )
        var archived = chat("old", in: "alpha")
        archived = archived.filed(archived: true)
        let live = SessionListCatalog.liveAdjusted([chat("a1", in: "alpha"), archived], inputs: inputs)
        XCTAssertEqual(Set(live.map(\.id)), ["a1", "live"])
        let tree = build(live, [project("alpha"), shared])
        XCTAssertEqual(tree.projectId(containing: "live"), "alpha")
    }

    func testTheCodeTabListStillNeverMixesWorkspaces() {
        let inputs = SessionListCatalog.Inputs(
            workspaceRoot: "/Users/alice/Projects/alpha", liveSessionId: "a1", liveLatestUserTurnMillis: nil, liveHasRealContent: false
        )
        let rows = SessionListCatalog.rows(
            [chat("a1", in: nil, root: "/Users/alice/Projects/alpha"), chat("b1", in: nil, root: "/Users/alice/Projects/beta")],
            inputs: inputs
        )
        XCTAssertEqual(rows.map(\.id), ["a1"])
    }

    func testTheCodeAndChatListsAskTheRuntimeDifferently() {
        XCTAssertTrue(MokunAPIService.listSessionsParams(allProjects: false).isEmpty, "Code keeps the param-less call")
        XCTAssertEqual(MokunAPIService.listSessionsParams(allProjects: true)["scope"] as? String, "all")
    }

    func testNewChatTargets() {
        let top = MokunAPIService.createSessionParams(worktreeBranch: nil, incognito: false, chatProjectId: nil)
        XCTAssertNil(top["chatProjectId"], "the wire leaves the project to the caller; the Chat tab's top row names the shared space")
        let inProject = MokunAPIService.createSessionParams(worktreeBranch: nil, incognito: false, chatProjectId: "alpha")
        XCTAssertEqual(inProject["chatProjectId"] as? String, "alpha")
        let loose = MokunAPIService.createSessionParams(worktreeBranch: nil, incognito: false, chatProjectId: ChatProject.sharedChatId)
        XCTAssertEqual(loose["chatProjectId"] as? String, "default-chat")
        let worktree = MokunAPIService.createSessionParams(worktreeBranch: " feature ", incognito: false, chatProjectId: nil)
        XCTAssertEqual(worktree["useWorktree"] as? Bool, true)
        XCTAssertEqual(worktree["branchName"] as? String, "feature")
    }

    @MainActor
    func testTheGenericNewChatEntriesAlwaysStartInTheSharedSpace() {
        let alpha = ChatProject(
            id: "alpha", name: "Alpha", summary: "", instructions: nil, pinned: nil, rootPath: "/p/alpha",
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: []
        )
        // The top row, ⌘N, ⌘K and "Start a chat" name no project, with a project's chat or home open.
        XCTAssertEqual(SessionListViewModel.newChatProjectId(project: nil, mode: .chat), ChatProject.sharedChatId)
        // A project's own entries (row "+", "New chat here", the home) name it.
        XCTAssertEqual(SessionListViewModel.newChatProjectId(project: alpha, mode: .chat), "alpha")
        XCTAssertNil(SessionListViewModel.newChatProjectId(project: nil, mode: .code), "Code stays in the open workspace")
    }

    @MainActor
    func testDisclosureKeepsOnlyTheUnfoldedSet() {
        let defaults = InMemoryDefaults()
        let first = ProjectTreeDisclosure(defaults: defaults)
        first.setExpanded("alpha", true)
        first.showsAllProjects = true
        first.showAllChats(of: "alpha")
        XCTAssertTrue(first.isExpanded("alpha"))

        let second = ProjectTreeDisclosure(defaults: defaults)
        XCTAssertTrue(second.isExpanded("alpha"))
        XCTAssertFalse(second.showsAllProjects, "show-more lasts as long as the window")
        XCTAssertFalse(second.showsAllChats(of: "alpha"))
        second.toggle("alpha")
        XCTAssertFalse(second.isExpanded("alpha"))
    }

    @MainActor
    func testShowMoreProjectsCollapsesAgainAndTheOpenProjectStaysVisibleEitherWay() {
        let tree = manyProjects(9)
        let disclosure = ProjectTreeDisclosure(defaults: InMemoryDefaults())
        XCTAssertEqual(tree.visibleProjects(showsAll: disclosure.showsAllProjects, openProjectId: "p8").visible.count, 6)
        disclosure.showsAllProjects = true
        XCTAssertEqual(tree.visibleProjects(showsAll: disclosure.showsAllProjects, openProjectId: "p8").visible.count, 9)
        disclosure.showsAllProjects = false
        let back = tree.visibleProjects(showsAll: disclosure.showsAllProjects, openProjectId: "p8")
        XCTAssertEqual(back.visible.map(\.id), ["p1", "p2", "p3", "p4", "p5", "p8"])
        XCTAssertEqual(back.hidden, 3)
    }

    @MainActor
    func testShowMoreChatsCollapsesAgainPerProject() {
        let rows = (1...12).map { chat("c\($0)", in: "alpha", ageMinutes: Double($0)) }
        let disclosure = ProjectTreeDisclosure(defaults: InMemoryDefaults())
        let items = ChatListFold.items(rows, scope: "alpha")
        disclosure.showAllChats(of: "alpha")
        XCTAssertEqual(ProjectTreeCut.visibleItems(items, showsAll: disclosure.showsAllChats(of: "alpha"), openSessionId: "c11").visible.count, 12)
        XCTAssertFalse(disclosure.showsAllChats(of: "beta"))
        disclosure.showFewerChats(of: "alpha")
        let cut = ProjectTreeCut.visibleItems(items, showsAll: disclosure.showsAllChats(of: "alpha"), openSessionId: "c11")
        XCTAssertEqual(cut.visible.count, ProjectTreeCut.visibleChatLimit + 1)
        XCTAssertTrue(cut.visible.contains { $0.contains("c11") })
    }

    func testTheSessionCacheKeyIsDecidedInOnePlace() {
        let folder = MokunAPIService.sessionsScopeKey(allProjects: false, workspaceRoot: "/Users/alice/Projects/alpha", current: "/other")
        XCTAssertEqual(folder, "/Users/alice/Projects/alpha")
        let current = MokunAPIService.sessionsScopeKey(allProjects: false, workspaceRoot: nil, current: "/other")
        XCTAssertEqual(current, "/other")
        let all = MokunAPIService.sessionsScopeKey(allProjects: true, workspaceRoot: "/ignored", current: "/other")
        XCTAssertEqual(all, MokunAPIService.allProjectsSessionsScope)
    }

    @MainActor
    func testBothTabsWarmTheTreesList() {
        let api = MokunAPIService.shared
        let before = api.warmsAllProjectSessions
        defer { api.warmsAllProjectSessions = before }
        api.warmsAllProjectSessions = true
        XCTAssertTrue(api.warmsAllProjectSessions, "a runtime warms the all-projects list for either tree")
        XCTAssertFalse(MokunSurfaceMode.code.capabilities.showsChatProjects, "Code lists workspaces, not chat projects")
        XCTAssertTrue(MokunSurfaceMode.chat.capabilities.showsChatProjects)
    }
}
