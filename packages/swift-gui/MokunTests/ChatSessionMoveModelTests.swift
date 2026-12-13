import XCTest
@testable import Mokun

/// Moving a chat to another chat project: the sheet's draft, the drop with its Undo toast, the plain words
/// for every refusal code, and the row the list shows after a move. The runtime is a stub; data is invented.
@MainActor
final class ChatSessionMoveModelTests: XCTestCase {
    private final class Mover: SessionMoving {
        var calls: [(sessionId: String, projectId: String, copyMemories: Bool)] = []
        var answers: [SessionMoveOutcome] = []
        var failure: Error?

        func moveSessionToProject(sessionId: String, projectId: String, copyMemories: Bool) async throws -> SessionMoveOutcome {
            calls.append((sessionId, projectId, copyMemories))
            if let failure { throw failure }
            return answers.isEmpty ? .moved(Self.moved(sessionId, projectId)) : answers.removeFirst()
        }

        static func moved(
            _ sessionId: String, _ projectId: String, dropped: [String] = [], memories: Int? = nil, keptLeft: [String] = []
        ) -> SessionMoveResult {
            SessionMoveResult(
                sessionId: sessionId, projectId: projectId, projectRoot: "/Users/alice/Projects/\(projectId)",
                droppedFolders: dropped, memoriesCopied: memories, keptFilesLeft: keptLeft
            )
        }
    }

    private func project(_ id: String, pinned: Bool = false, updatedAt: TimeInterval = 1) -> ChatProject {
        ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: nil, pinned: pinned ? true : nil,
            rootPath: "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: updatedAt, documents: [], readOnlyPaths: []
        )
    }

    private var projects: [ChatProject] {
        [project("alpha", updatedAt: 3), project("beta", pinned: true, updatedAt: 1), project("gamma", updatedAt: 2),
         ChatProject.sharedChatPlaceholder(rootPath: "/Users/alice/Chat Workspace")]
    }

    private let session = SessionSummary(
        id: "chat-1", title: "Plan the raised beds", updatedAt: 1_700_000_000_000, messageCount: 4,
        projectName: "Alpha", workspaceRoot: "/Users/alice/Projects/alpha", projectId: "alpha"
    )

    @MainActor
    private struct World {
        let model = ChatSessionMoveModel()
        let list = SessionListViewModel(listsAllProjects: true)
        let appState = MokunAppState()
        let mover = Mover()
    }

    /// The refresh a move schedules is a debounced load against the shared service: cancel it with the test.
    private func makeWorld() -> World {
        let world = World()
        addTeardownBlock { @MainActor in world.list.cancelPendingWork() }
        return world
    }

    private func context(_ world: World) -> ChatSessionMoveModel.Context {
        ChatSessionMoveModel.Context(
            projects: projects, list: world.list, mover: world.mover, apiService: MokunAPIService.shared, appState: world.appState
        )
    }

    // MARK: Choices

    func testTheSheetOffersTheOtherProjectsPinnedFirstAndTheSharedSpaceLast() {
        let targets = ChatSessionMoveModel.targets(excluding: "alpha", from: projects)
        XCTAssertEqual(targets.map(\.id), ["beta", "gamma", ChatProject.sharedChatId])
        let fromShared = ChatSessionMoveModel.targets(excluding: ChatProject.sharedChatId, from: projects)
        XCTAssertEqual(fromShared.map(\.id), ["beta", "alpha", "gamma"])
    }

    // MARK: Sheet

    func testConfirmMovesTheChatKeepsItSelectedAndClosesTheSheet() async {
        let world = makeWorld()
        world.appState.selectedSessionId = session.id
        world.list.sessions = [session]
        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = "beta"

        let moved = await world.model.confirmDraft(context(world))

        XCTAssertTrue(moved)
        XCTAssertNil(world.model.draft)
        XCTAssertEqual(world.mover.calls.map(\.projectId), ["beta"])
        XCTAssertEqual(world.appState.selectedSessionId, session.id, "the moved chat stays selected")
        let row = world.list.sessions.first { $0.id == session.id }
        XCTAssertEqual(row?.projectId, "beta")
        XCTAssertEqual(row?.workspaceRoot, "/Users/alice/Projects/beta")
        XCTAssertEqual(world.appState.toast?.text, "Moved to Beta")
        XCTAssertNil(world.appState.toast?.action, "only a drop offers Undo")
    }

    func testMemoriesTravelOnlyWhenAskedAndNeverToTheSharedSpace() async {
        let world = makeWorld()
        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = "beta"
        world.model.draft?.copyMemories = true
        await world.model.confirmDraft(context(world))
        XCTAssertEqual(world.mover.calls.last?.copyMemories, true)

        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = ChatProject.sharedChatId
        world.model.draft?.copyMemories = true
        await world.model.confirmDraft(context(world))
        XCTAssertEqual(world.mover.calls.last?.copyMemories, false)

        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = "gamma"
        await world.model.confirmDraft(context(world))
        XCTAssertEqual(world.mover.calls.last?.copyMemories, false, "off by default")
    }

    func testARefusalStaysInTheSheetInPlainWords() async {
        let world = makeWorld()
        world.mover.answers = [.refused(.sessionRunning, runtimeError: "chat is generating")]
        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = "beta"
        world.list.sessions = [session]

        let moved = await world.model.confirmDraft(context(world))

        XCTAssertFalse(moved)
        XCTAssertNotNil(world.model.draft, "the sheet stays open")
        XCTAssertEqual(world.model.failureText, "This chat is still running. Stop it or wait until it finishes, then move it.")
        XCTAssertEqual(world.list.sessions.first?.projectId, "alpha", "nothing moved in the list")
    }

    func testEveryRefusalCodeHasItsOwnWords() {
        let codes = ["unavailable", "session_not_found", "not_a_chat", "project_not_found", "session_running",
                     "session_waiting", "session_incognito", "design_project", "same_project", "target_exists", "move_failed"]
        let texts = codes.map { SessionMoveRefusal(code: $0).text(runtimeError: "runtime sentence") }
        XCTAssertEqual(Set(texts).count, codes.count, "no two codes share a sentence")
        XCTAssertFalse(texts.contains("runtime sentence"))
        XCTAssertEqual(SessionMoveRefusal(code: "session_waiting").text(runtimeError: ""),
                       "This chat is waiting for your answer or approval. Answer it first, then move it.")
        XCTAssertEqual(SessionMoveRefusal(code: "session_incognito").text(runtimeError: ""),
                       "Incognito chats are never saved, so they cannot be moved.")
        XCTAssertEqual(SessionMoveRefusal(code: "from_the_future").text(runtimeError: "Too new"), "Too new", "an unknown code shows the runtime's sentence")
    }

    func testTheWireDecodesIntoAnOutcome() {
        XCTAssertEqual(
            SessionMoveOutcome(wire: ["success": false, "code": "target_exists", "error": "x"]),
            .refused(.targetExists, runtimeError: "x")
        )
        let moved = SessionMoveOutcome(wire: [
            "success": true, "sessionId": "c", "projectId": "beta", "projectRoot": "/r",
            "movedFiles": true, "droppedFolders": ["/Users/alice/Projects/alpha/data"], "memoriesCopied": 2
        ])
        XCTAssertEqual(moved, .moved(SessionMoveResult(
            sessionId: "c", projectId: "beta", projectRoot: "/r", droppedFolders: ["/Users/alice/Projects/alpha/data"], memoriesCopied: 2
        )))
    }

    func testKeptFilesThatStayedInTheOldProjectAreNamedInTheToast() async throws {
        let world = makeWorld()
        world.list.sessions = [session]
        world.mover.answers = [.moved(Mover.moved("chat-1", "beta", dropped: ["/Users/alice/Projects/alpha/data"], keptLeft: ["library/Bed layout", "library/plan.html"]))]

        _ = await world.model.drop(session, from: "alpha", onto: projects[1], context(world))

        let toast = try XCTUnwrap(world.appState.toast)
        XCTAssertEqual(toast.text, "Moved to Beta · Folder access not carried over: data · Stayed in Alpha: Bed layout, plan.html")
        XCTAssertEqual(
            SessionMoveOutcome(wire: ["success": true, "sessionId": "c", "projectId": "beta", "projectRoot": "/r", "keptFilesLeft": ["library/x"]]),
            .moved(SessionMoveResult(sessionId: "c", projectId: "beta", projectRoot: "/r", droppedFolders: [], memoriesCopied: nil, keptFilesLeft: ["library/x"]))
        )
        XCTAssertEqual(ChatSessionMoveModel.movedText(to: projects[1], result: Mover.moved("c", "beta")), "Moved to Beta")
    }

    // MARK: Drop and Undo

    func testADropMovesAtOnceWithoutMemoriesAndOffersUndo() async throws {
        let world = makeWorld()
        world.list.sessions = [session]

        let taken = await world.model.drop(session, from: "alpha", onto: projects[1], context(world))

        XCTAssertTrue(taken)
        XCTAssertEqual(world.mover.calls.count, 1)
        XCTAssertEqual(world.mover.calls[0].copyMemories, false)
        let toast = try XCTUnwrap(world.appState.toast)
        XCTAssertEqual(toast.text, "Moved to Beta")
        XCTAssertEqual(toast.actionTitle, "Undo")
        XCTAssertFalse(toast.isError)
    }

    func testUndoMovesTheChatBackAndOffersNoSecondUndo() async throws {
        let world = makeWorld()
        world.list.sessions = [session]
        await world.model.drop(session, from: "alpha", onto: projects[1], context(world))
        let undo = try XCTUnwrap(world.appState.toast?.action)

        undo()
        try await waitUntil { world.mover.calls.count == 2 }

        XCTAssertEqual(world.mover.calls.map(\.projectId), ["beta", "alpha"])
        XCTAssertEqual(world.mover.calls[1].copyMemories, false)
        XCTAssertEqual(world.list.sessions.first?.projectId, "alpha")
        XCTAssertEqual(world.appState.toast?.text, "Moved to Alpha")
        XCTAssertNil(world.appState.toast?.action)
    }

    func testDroppingOnTheChatsHeaderLeavesTheProject() async {
        let world = makeWorld()
        world.list.sessions = [session]
        let sharedSpace = projects[3]
        await world.model.drop(session, from: "alpha", onto: sharedSpace, context(world))
        XCTAssertEqual(world.mover.calls.first?.projectId, ChatProject.sharedChatId)
        XCTAssertEqual(world.appState.toast?.text, "Moved to Chats")
    }

    func testADropOnTheChatsOwnProjectDoesNothing() async {
        let world = makeWorld()
        let taken = await world.model.drop(session, from: "alpha", onto: projects[0], context(world))
        XCTAssertFalse(taken)
        XCTAssertTrue(world.mover.calls.isEmpty)
    }

    func testARefusedDropToastsTheReasonAndOffersNoUndo() async {
        let world = makeWorld()
        world.mover.answers = [.refused(.sessionIncognito, runtimeError: "")]
        let taken = await world.model.drop(session, from: "alpha", onto: projects[1], context(world))
        XCTAssertFalse(taken)
        XCTAssertEqual(world.appState.toast?.isError, true)
        XCTAssertEqual(world.appState.toast?.text, "Incognito chats are never saved, so they cannot be moved.")
        XCTAssertNil(world.appState.toast?.action)
    }

    func testFolderAccessThatDidNotTravelIsNamedAfterTheMove() async {
        let world = makeWorld()
        world.mover.answers = [.moved(Mover.moved(
            session.id, "beta", dropped: ["/Users/alice/Projects/alpha/data", "/Users/alice/Projects/alpha/notes"]
        ))]
        await world.model.drop(session, from: "alpha", onto: projects[1], context(world))
        XCTAssertEqual(world.appState.toast?.text, "Moved to Beta · Folder access not carried over: data, notes")
    }

    func testANetworkFailureIsReportedNotSwallowed() async {
        let world = makeWorld()
        world.mover.failure = APIError.serverError("offline")
        world.model.begin(session, sourceProjectId: "alpha")
        world.model.draft?.targetProjectId = "beta"
        let moved = await world.model.confirmDraft(context(world))
        XCTAssertFalse(moved)
        XCTAssertNotNil(world.model.failureText)
    }

    // MARK: Active project

    func testTheActiveProjectFollowsTheOpenChat() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-follow-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let index = root.appendingPathComponent("Chat Projects/index.json")
        try FileManager.default.createDirectory(at: index.deletingLastPathComponent(), withIntermediateDirectories: true)
        let record: [String: Any] = [
            "id": "alpha", "name": "Alpha", "rootPath": root.appendingPathComponent("alpha").path, "createdAt": 1, "updatedAt": 1
        ]
        try JSONSerialization.data(withJSONObject: ["projects": [record]]).write(to: index)
        let defaults = InMemoryDefaults()
        let store = ChatProjectStore(appSupportRoot: root, defaults: defaults)
        XCTAssertEqual(store.activeProject?.id, ChatProject.sharedChatId)
        let list = SessionListViewModel(listsAllProjects: true)
        let runtime = RuntimeManager()

        list.followOpenChat(inProject: nil, chatProjects: store, runtimeManager: runtime)
        list.followOpenChat(inProject: "unknown", chatProjects: store, runtimeManager: runtime)
        XCTAssertEqual(store.activeProject?.id, ChatProject.sharedChatId, "no open chat, or a project the store does not know: nothing to follow")

        list.followOpenChat(inProject: "alpha", chatProjects: store, runtimeManager: runtime)
        XCTAssertEqual(store.activeProject?.id, "alpha")
        list.followOpenChat(inProject: ChatProject.sharedChatId, chatProjects: store, runtimeManager: runtime)
        XCTAssertEqual(store.activeProject?.id, ChatProject.sharedChatId)
    }

    // MARK: Helpers

    private func waitUntil(_ condition: @MainActor () -> Bool) async throws {
        for _ in 0..<100 where !condition() { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(condition())
    }
}
