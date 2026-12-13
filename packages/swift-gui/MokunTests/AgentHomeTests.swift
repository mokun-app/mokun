import XCTest
@testable import Mokun

/// An automation's home project: how a request names it (absent, null or an id), the editor's choice and what
/// saving or changing it sends, the page's tags and filter, and how the list rows decode. Invented data only.
@MainActor
final class AgentHomeTests: XCTestCase {
    private func project(_ id: String, name: String? = nil, archived: Bool = false, design: Bool = false) -> ChatProject {
        ChatProject(
            id: id, name: name ?? id.capitalized, summary: "", instructions: nil, pinned: nil,
            rootPath: "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [],
            design: design ? ChatProjectDesign(outputType: "deck") : nil, archived: archived ? true : nil
        )
    }

    private func agent(_ name: String, home: String? = nil, callable: Bool = false, source: String = "project") -> AgentSummary {
        AgentSummary(
            name: name, projectId: home ?? ChatProject.sharedChatId, homeProjectId: home, homeProjectName: home?.capitalized,
            callable: callable, title: name.capitalized, description: "d", prompt: "do it", source: source, readOnly: false
        )
    }

    // MARK: Absent, null and an id

    func testTheThreeProjectStatesAreThreeDistinctWireShapes() throws {
        var absent: [String: Any] = ["name": "daily"]
        AgentHomeParam.onScreen.apply(to: &absent)
        XCTAssertNil(absent["projectId"], "absent means the project on screen")

        var null: [String: Any] = [:]
        AgentHomeParam.none.apply(to: &null)
        XCTAssertTrue(null["projectId"] is NSNull)
        let json = try String(data: JSONSerialization.data(withJSONObject: null), encoding: .utf8)
        XCTAssertEqual(json, #"{"projectId":null}"#, "null reaches the runtime as JSON null")

        var named: [String: Any] = [:]
        AgentHomeParam.project("garden").apply(to: &named)
        XCTAssertEqual(named["projectId"] as? String, "garden")
    }

    func testExistingCallsNeverSendNullByAccident() {
        XCTAssertNil(AgentRunRequest(name: "daily").params["projectId"])
        XCTAssertNil(AgentRunRequest(name: "daily", projectId: "").params["projectId"])
        XCTAssertEqual(AgentRunRequest(name: "daily", projectId: "garden").params["projectId"] as? String, "garden")
        XCTAssertNil(AgentSavePrecondition.create.params["projectId"])
    }

    func testAMoveNamesBothHomesWithTheirOwnState() {
        let from = AgentHomeChoice(projectId: "garden").location.wire
        let to = AgentHomeChoice(projectId: nil, callable: false).location.wire
        XCTAssertEqual(from["scope"] as? String, "project")
        XCTAssertEqual(from["projectId"] as? String, "garden")
        XCTAssertEqual(to["scope"] as? String, "project")
        XCTAssertTrue(to["projectId"] is NSNull, "no project, not callable: the chats without a project")
        let callable = AgentHomeChoice(projectId: nil, callable: true).location.wire
        XCTAssertEqual(callable["scope"] as? String, "user")
        XCTAssertNil(callable["projectId"], "a callable automation has no project to name")
    }

    // MARK: The choice

    func testAProjectIsNeverCallableAndNoProjectStartsOff() {
        var choice = AgentHomeChoice(projectId: nil, callable: true)
        XCTAssertEqual(choice.scope, .user)
        choice.choose(project: "garden")
        XCTAssertFalse(choice.callable)
        XCTAssertEqual(choice.scope, .project)
        choice.setCallable(true)
        XCTAssertFalse(choice.callable, "the switch exists only without a project")
        choice.choose(project: nil)
        XCTAssertFalse(choice.callable)
        choice.setCallable(true)
        XCTAssertEqual(choice.location, AgentHomeLocation(scope: .user, home: .onScreen))
    }

    func testTheChoiceOfAListedAutomation() {
        XCTAssertEqual(AgentHomeChoice(agent("a", home: "garden")), AgentHomeChoice(projectId: "garden"))
        XCTAssertEqual(AgentHomeChoice(agent("b", callable: true, source: "user")), AgentHomeChoice(projectId: nil, callable: true))
        XCTAssertEqual(AgentHomeChoice(agent("c")), AgentHomeChoice(projectId: nil, callable: false))
    }

    // MARK: The picker's catalog

    func testTheCatalogListsChatProjectsInOrderWithoutSharedDesignOrArchived() {
        let catalog = AgentHomeCatalog(
            records: [project("kiln"), .sharedChatPlaceholder(rootPath: "/x"), project("garden"), project("deck", design: true), project("old", archived: true)],
            onScreenProjectId: "garden"
        )
        XCTAssertEqual(catalog.projects.map(\.id), ["kiln", "garden"], "the runtime's order, never re-sorted")
        XCTAssertEqual(catalog.title(for: AgentHomeChoice(projectId: "garden")), "Garden")
        XCTAssertEqual(catalog.title(for: AgentHomeChoice()), "No project")
        XCTAssertEqual(catalog.choice(project: "old"), AgentHomeChoice(), "an unknown project is no project")
        XCTAssertTrue(catalog.offersCallable(AgentHomeChoice()))
        XCTAssertFalse(catalog.offersCallable(AgentHomeChoice(projectId: "kiln")))
    }

    // MARK: The list

    func testRowsDecodeTheirHomeAndAnOlderRuntimeFallsBackToTheFolder() throws {
        let wire = #"{"name":"daily","projectId":"garden","homeProjectId":"garden","homeProjectName":"Garden","callable":false,"title":"Daily","source":"project"}"#
        let decoded = try JSONDecoder().decode(AgentSummary.self, from: Data(wire.utf8))
        XCTAssertEqual(decoded.homeProjectId, "garden")
        XCTAssertEqual(decoded.homeProjectName, "Garden")
        XCTAssertFalse(decoded.callable)
        let none = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"x","homeProjectId":null,"callable":true,"source":"user"}"#.utf8))
        XCTAssertNil(none.homeProjectId)
        XCTAssertTrue(none.callable)
        let old = try JSONDecoder().decode(AgentSummary.self, from: Data(#"{"name":"y","source":"user"}"#.utf8))
        XCTAssertTrue(old.callable, "without the field, a user-scope file is the callable one")
    }

    func testTwoHomesMayHoldTheSameHandleWithoutSharingARow() {
        XCTAssertNotEqual(agent("nightly", home: "garden").id, agent("nightly", home: "kiln").id)
    }

    func testTheFilterExistsOnlyWithMoreThanOneHome() {
        let catalog = AgentHomeCatalog(records: [project("kiln"), project("garden")], onScreenProjectId: nil)
        XCTAssertTrue(AgentHomeFilter.options(for: [agent("a", home: "garden"), agent("b", home: "garden")], catalog: catalog).isEmpty)
        let options = AgentHomeFilter.options(for: [agent("a"), agent("b", home: "garden"), agent("c", home: "kiln")], catalog: catalog)
        XCTAssertEqual(options, [.project("kiln"), .project("garden"), .noProject], "projects in the sidebar's order, no project last")
        XCTAssertTrue(AgentHomeFilter.project("garden").matches(agent("b", home: "garden")))
        XCTAssertFalse(AgentHomeFilter.noProject.matches(agent("b", home: "garden")))
    }

    func testTheViewModelFiltersAndPreselectsNewAutomationsByTheFilter() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent("a"), agent("b", home: "garden"), agent("c", home: "kiln")]
        let model = AgentsViewModel(api: api)
        model.homes = AgentHomeCatalog(records: [project("kiln"), project("garden")], onScreenProjectId: nil)
        model.load()
        await waitUntil("list") { model.agents.count == 3 }
        XCTAssertEqual(api.everyProjectLists, 1, "the Chat tab lists every project in one call")
        XCTAssertEqual(model.shownAgents.count, 3)
        model.homeFilter = .project("garden")
        XCTAssertEqual(model.shownAgents.map(\.name), ["b"])
        model.beginNew()
        XCTAssertEqual(model.editor?.draft.home, AgentHomeChoice(projectId: "garden"), "a new automation starts in the filtered project")
        model.closeEditor()
        model.beginNew(homeProjectId: "kiln")
        XCTAssertEqual(model.editor?.draft.home, AgentHomeChoice(projectId: "kiln"), "the project it came from wins")
        model.closeEditor()
        model.homeFilter = .all
        model.beginNew()
        XCTAssertEqual(model.editor?.draft.home, AgentHomeChoice(), "else no project")
    }

    func testTheCodeTabHasNoHomesAndKeepsItsCalls() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent("a")]
        let model = AgentsViewModel(api: api)
        model.triggersEditable = false
        model.load()
        await waitUntil("list") { model.agents.count == 1 }
        XCTAssertEqual(api.everyProjectLists, 0)
        model.beginNew()
        let editor = try XCTUnwrap(model.editor)
        XCTAssertNil(editor.homes, "no Project row")
        XCTAssertEqual(editor.writeLocation.home, .onScreen, "the workspace stays implied: no projectId is sent")
    }

    // MARK: Saving and moving

    private func editor(for existing: AgentSummary?, api: StubAgentsAPI) throws -> AgentEditorModel {
        api.agents = existing.map { [$0] } ?? []
        let model = AgentsViewModel(api: api)
        model.homes = AgentHomeCatalog(records: [project("kiln"), project("garden")], onScreenProjectId: nil)
        if let existing { model.edit(existing) } else { model.beginNew() }
        return try XCTUnwrap(model.editor)
    }

    func testANewAutomationIsWrittenToTheChosenHome() async throws {
        let api = StubAgentsAPI()
        let editor = try editor(for: nil, api: api)
        editor.setTitle("Water the beds", debounce: .zero)
        editor.setName("water")
        editor.draft.prompt = "Remind me."
        editor.draft.home.choose(project: "garden")
        editor.save()
        await waitUntil("saved") { !editor.isSaving && api.savedHomes.count == 1 }
        XCTAssertEqual(api.savedHomes, [.project("garden")])
        XCTAssertEqual(api.savedScopes, [.project])
        XCTAssertTrue(api.moves.isEmpty)

        let second = try self.editor(for: nil, api: StubAgentsAPI())
        second.draft.home.setCallable(true)
        XCTAssertEqual(second.writeLocation, AgentHomeLocation(scope: .user, home: .onScreen))
        second.draft.home.setCallable(false)
        XCTAssertEqual(second.writeLocation, AgentHomeLocation(scope: .project, home: .none))
    }

    func testChangingTheHomeOfASavedAutomationMovesItAndKeepsEditsWhereTheyWere() async throws {
        let api = StubAgentsAPI()
        let editor = try editor(for: agent("nightly", home: "garden"), api: api)
        XCTAssertFalse(editor.hasUnsavedChanges)
        editor.draft.home.choose(project: "kiln")
        XCTAssertTrue(editor.hasUnsavedChanges, "the home is part of the form")
        editor.save()
        await waitUntil("moved") { !editor.isSaving && api.moves.count == 1 }
        let move = try XCTUnwrap(api.moves.first)
        XCTAssertEqual(move.name, "nightly")
        XCTAssertEqual(move.from, AgentHomeLocation(scope: .project, home: .project("garden")))
        XCTAssertEqual(move.to, AgentHomeLocation(scope: .project, home: .project("kiln")))
        XCTAssertTrue(api.savedHomes.isEmpty, "nothing but the home changed: no rewrite of the file")
        XCTAssertEqual(editor.draft.savedHome, AgentHomeChoice(projectId: "kiln"))
        XCTAssertEqual(editor.draft.projectKey, "kiln", "later calls address the new home")
        XCTAssertFalse(editor.hasUnsavedChanges)

        editor.draft.prompt = "changed"
        editor.draft.home.choose(project: nil)
        editor.draft.home.setCallable(true)
        editor.save()
        await waitUntil("second move") { !editor.isSaving && api.moves.count == 2 }
        XCTAssertEqual(api.savedHomes, [.project("kiln")], "the edit is written where the file was, then it moves")
        XCTAssertEqual(api.moves[1].to, AgentHomeLocation(scope: .user, home: .onScreen))
    }

    func testARefusedMoveSaysItAndNeedsTrustSaysWhatToDo() async throws {
        let api = StubAgentsAPI()
        let editor = try editor(for: agent("nightly", home: "garden"), api: api)
        editor.draft.home.choose(project: "kiln")
        api.moveRefusal = AgentCodedError(code: "agent_exists", message: "Kiln already has an automation named nightly.")
        editor.save()
        await waitUntil("refused") { !editor.isSaving && editor.failure != nil }
        XCTAssertEqual(editor.failure?.message, "Kiln already has an automation named nightly.", "the runtime's own words")
        XCTAssertTrue(editor.hasUnsavedChanges, "the form still holds the choice")
        XCTAssertEqual(editor.draft.savedHome, AgentHomeChoice(projectId: "garden"))

        api.moveRefusal = AgentCodedError(code: "needs_trust", message: "untrusted")
        editor.save()
        await waitUntil("needs trust") { !editor.isSaving && editor.failure?.message != "Kiln already has an automation named nightly." }
        XCTAssertEqual(editor.failure?.message, AgentHomeRefusal.text(for: AgentCodedError(code: "needs_trust", message: "")))
        XCTAssertFalse((editor.failure?.message ?? "").contains("untrusted"))
    }

    func testPausingRunningAndDeletingAddressTheAutomationsOwnHome() async throws {
        let api = StubAgentsAPI()
        api.agents = [agent("nightly", home: "kiln")]
        let model = AgentsViewModel(api: api)
        model.load()
        await waitUntil("list") { model.agents.count == 1 }
        model.runNow(model.agents[0])
        await waitUntil("run") { !api.startedRequests.isEmpty }
        XCTAssertEqual(api.startedRequests.first?.projectId, "kiln")
    }

    // MARK: Preview line

    func testARowDecodesItsPreviewAndKeepsItThroughACopy() throws {
        let wire = #"{"id":"s1","updatedAt":1800000000000,"preview":"Here is the plan for the bed layout."}"#
        let row = try JSONDecoder().decode(SessionSummary.self, from: Data(wire.utf8))
        XCTAssertEqual(row.preview, "Here is the plan for the bed layout.")
        XCTAssertEqual(row.touchingRecency().preview, row.preview)
        XCTAssertEqual(row.filed(pinned: true).preview, row.preview)
        let none = try JSONDecoder().decode(SessionSummary.self, from: Data(#"{"id":"s2","updatedAt":1,"preview":""}"#.utf8))
        XCTAssertNil(none.preview, "an empty line leaves the row one line")
    }
}
