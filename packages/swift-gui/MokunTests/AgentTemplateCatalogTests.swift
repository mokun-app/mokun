import XCTest
@testable import Mokun

@MainActor
final class AgentTemplateCatalogTests: XCTestCase {
    private func decode(_ json: String) throws -> [BundledAgentTemplate] {
        try JSONDecoder().decode(AgentTemplateListResult.self, from: Data(#"{"success":true,"templates":\#(json)}"#.utf8)).templates
    }

    private func templates() throws -> [BundledAgentTemplate] {
        try decode("""
        [{"id":"morning-briefing","category":"work","handle":"morning-briefing","title":"Morning briefing","description":"The day in one list.",
          "instruction":"Summarize.","triggers":[{"kind":"schedule","every":"weekday","at":"08:00"}],"tools":["web_search"],"grants":["web_search"],
          "notifyMode":"always","session":"new","deliver":[],"connectors":["todoist"],"setup":[]},
         {"id":"invoice-sorter","category":"documents","handle":"invoice-sorter","title":"Invoice sorter","description":"Files new invoices.",
          "instruction":"Sort.","triggers":[{"kind":"folder","path":"~/Downloads","pattern":"*.pdf","summary":"New *.pdf in Downloads"}],"tools":["Read","Write"],"grants":["Read","Write"],
          "notifyMode":"when_result","session":"new","deliver":[],"connectors":[],"setup":["folder"]},
         {"id":"reminder-summary","category":"home","handle":"reminder","title":"Reminder","description":"Once, with a summary.",
          "instruction":"Remind me about ...","triggers":[],"tools":[],"grants":[],"notifyMode":"always","session":"new","deliver":[],
          "connectors":[],"setup":["time","text"]},
         {"id":"overnight-research","category":"learning","handle":"overnight","title":"Overnight research","description":"Looks things up.",
          "instruction":"Research ...","triggers":[{"kind":"schedule","every":"day","at":"02:00"}],"tools":[],"grants":[],"notifyMode":"always",
          "session":"new","deliver":["file"],"connectors":[],"setup":["text"]},
         {"id":"future","category":"teleport","handle":"future","title":"From the future","description":"","instruction":"x"}]
        """)
    }

    func testCardsCarryTitleDescriptionCategoryAndTriggerSummary() throws {
        let cards = AgentTemplateCatalog.cards(try templates())
        XCTAssertEqual(cards.map(\.id), ["morning-briefing", "invoice-sorter", "reminder-summary", "overnight-research", "future"])
        XCTAssertEqual(cards[0].title, "Morning briefing")
        XCTAssertEqual(cards[0].category, .work)
        XCTAssertNotNil(cards[0].triggerSummary)
        XCTAssertEqual(cards[2].triggerSummary, nil, "no trigger, nothing to summarize")
        XCTAssertNil(cards[4].category, "a category a newer runtime adds is listed under All only")
    }

    func testTheFolderTemplateShowsItsFolderAndWhatIsLeftToDo() throws {
        let card = try XCTUnwrap(AgentTemplateCatalog.cards(try templates()).first { $0.id == "invoice-sorter" })
        XCTAssertEqual(card.setup, [.folder])
        let caption = try XCTUnwrap(card.caption)
        XCTAssertTrue(caption.contains("Downloads"), caption)
        XCTAssertTrue(caption.hasSuffix(AgentTemplateSetup.folder.hint), caption)
    }

    func testConnectorHintNamesWhatIsMissingAndVanishesOnceConnected() throws {
        let list = try templates()
        let state = AgentConnectorState(titles: ["todoist": "Todoist"], connected: [])
        let missing = try XCTUnwrap(AgentTemplateCatalog.cards(list, connectors: state).first)
        XCTAssertEqual(missing.missingConnectors.map(\.title), ["Todoist"])
        XCTAssertTrue(try XCTUnwrap(missing.connectorHint).contains("Todoist"))

        let connected = AgentConnectorState(titles: ["todoist": "Todoist"], connected: ["todoist"])
        XCTAssertNil(AgentTemplateCatalog.cards(list, connectors: connected).first?.connectorHint)

        let unknown = try XCTUnwrap(AgentTemplateCatalog.cards(list).first)
        XCTAssertEqual(unknown.connectors.map(\.title), ["Todoist"], "an id without a catalog title reads as the id with a capital")
    }

    func testCategoriesFollowTheCatalogOrderAndSkipEmptyOnes() throws {
        let cards = AgentTemplateCatalog.cards(try templates())
        XCTAssertEqual(AgentTemplateCatalog.categories(in: cards), [.work, .documents, .learning, .home])
        XCTAssertEqual(AgentTemplateCatalog.filter(cards, by: .documents).map(\.id), ["invoice-sorter"])
        XCTAssertEqual(AgentTemplateCatalog.filter(cards, by: nil).count, 5)
    }

    func testCodeWorkspacesDoNotAdvertiseTriggers() throws {
        let cards = AgentTemplateCatalog.cards(try templates(), showsTriggers: false)
        XCTAssertNil(cards[0].triggerSummary)
    }

    // MARK: Use template

    func testSeedCarriesEveryFieldOfTheDefinition() throws {
        let overnight = try XCTUnwrap(templates().first { $0.id == "overnight-research" })
        let seed = AgentTemplateCatalog.seed(overnight)
        XCTAssertEqual(seed.title, "Overnight research")
        XCTAssertEqual(seed.handle, "overnight")
        XCTAssertEqual(seed.deliver, ["file"])
        XCTAssertEqual(seed.notifyMode, .always)
        XCTAssertEqual(seed.triggers, overnight.triggers)
    }

    func testFocusFollowsTheSetupHints() throws {
        let list = try templates()
        let byId = { (id: String) in list.first { $0.id == id }! }
        XCTAssertEqual(AgentTemplateCatalog.seed(byId("invoice-sorter")).focus, .trigger(index: 0), "the folder trigger opens for its folder")
        XCTAssertEqual(AgentTemplateCatalog.seed(byId("reminder-summary")).focus, .trigger(index: nil), "no schedule yet: add one, starting as a date and time")
        XCTAssertEqual(AgentTemplateCatalog.seed(byId("overnight-research")).focus, .instruction)
        XCTAssertNil(AgentTemplateCatalog.seed(byId("morning-briefing")).focus)
    }

    func testCodeWorkspaceDropsTriggersAndTheirFocus() throws {
        let invoices = try XCTUnwrap(templates().first { $0.id == "invoice-sorter" })
        let seed = AgentTemplateCatalog.seed(invoices, editsTriggers: false)
        XCTAssertTrue(seed.triggers.isEmpty)
        XCTAssertNil(seed.focus)
    }

    func testViewModelOpensTheEditorPrefilledWithAUniqueHandle() async throws {
        let api = TemplateAPI(templates: try templates(), agents: [AgentSummary(name: "reminder", title: "Mine")])
        let model = AgentsViewModel(api: api)
        model.load()
        model.loadTemplates()
        await waitUntil("templates and agents loaded") { !model.bundledTemplates.isEmpty && !model.agents.isEmpty }
        model.begin(templateId: "reminder-summary")
        let editor = try XCTUnwrap(model.editor)
        XCTAssertEqual(editor.draft.title, "Reminder")
        await waitUntil("the runtime's free handle replaces the taken one") { editor.draft.name == "reminder-2" }
        XCTAssertNil(editor.handleRefusal, "a proposed handle is replaced, not refused")
        XCTAssertEqual(editor.draft.prompt, "Remind me about ...")
        XCTAssertEqual(editor.focus, .trigger(index: nil))
        XCTAssertTrue(editor.draft.isNew)

        model.begin(templateId: "overnight-research")
        XCTAssertEqual(model.editor?.draft.deliver, ["file"])
        XCTAssertEqual(model.editor?.draft.triggers.count, 1)
    }
}

@MainActor
private final class TemplateAPI: AgentsAPI {
    let templates: [BundledAgentTemplate]
    let agents: [AgentSummary]

    init(templates: [BundledAgentTemplate], agents: [AgentSummary]) {
        self.templates = templates
        self.agents = agents
    }

    func listAgents() async throws -> [AgentSummary] { agents }
    func listAgentTemplates() async throws -> [BundledAgentTemplate] { templates }
    /// The runtime's answer about a handle: a listed one is refused with a free one beside it.
    func suggestAgentName(title: String, handle: String?, projectId: String?) async throws -> AgentHandleCheck? {
        guard let handle else { return nil }
        guard agents.contains(where: { $0.name == handle }) else { return AgentHandleCheck(name: handle) }
        return AgentHandleCheck(name: "\(handle)-2", valid: false, reason: "Taken.")
    }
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
