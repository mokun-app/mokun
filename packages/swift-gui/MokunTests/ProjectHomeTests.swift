import XCTest
@testable import Mokun

/// A chat project's home: how it opens and which project the panes then speak for, what its tabs count, and
/// how the fields edited on it are saved. Runtime and chats are invented and in memory.
@MainActor
final class ProjectHomeTests: XCTestCase {
    private var root: URL!
    private var defaults: UserDefaults!
    private var runtime: HomeRuntimeFake!
    private var store: ChatProjectStore!

    override func setUp() async throws {
        try await super.setUp()
        root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-home-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defaults = InMemoryDefaults()
        // Read when the app state is made, so the window starts in the Chat tab without writing the user's preferences.
        UserDefaults.standard.setVolatileDomain(["surfaceMode": "chat"], forName: UserDefaults.argumentDomain)
        runtime = HomeRuntimeFake(root: root)
        store = ChatProjectStore(appSupportRoot: root, defaults: defaults)
        store.runtimeAPI = runtime
        await store.refresh()
    }

    override func tearDown() async throws {
        UserDefaults.standard.removeVolatileDomain(forName: UserDefaults.argumentDomain)
        try? FileManager.default.removeItem(at: root)
        store = nil
        runtime = nil
        try await super.tearDown()
    }

    private func project(_ id: String) throws -> ChatProject {
        try XCTUnwrap(store.project(with: id))
    }

    private func makeProjects() async throws -> (garden: ChatProject, report: ChatProject) {
        let garden = try await store.createProject(name: "Garden Planner", summary: "Beds and seeds")
        let report = try await store.createProject(name: "Quarterly Report")
        return (garden, report)
    }

    // MARK: Opening

    func testOpeningAHomeLeavesTheOpenChatAndTheFocusedProjectAlone() async throws {
        let (garden, report) = try await makeProjects()
        let appState = MokunAppState()
        appState.selectedSessionId = "open-chat"
        let projectCount = runtime.projectCount
        XCTAssertEqual(store.activeProject?.id, report.id, "creating a project selects it")

        ProjectHomeNavigation.open(garden, tab: .knowledge, appState: appState)

        XCTAssertEqual(store.activeProject?.id, report.id, "the Chat tab keeps the project of the open chat")
        XCTAssertEqual(appState.selectedSessionId, "open-chat")
        XCTAssertEqual(runtime.projectCount, projectCount)
        XCTAssertEqual(appState.chatDestination, .projectHome)
        XCTAssertEqual(appState.projectHomeId, garden.id)
        XCTAssertEqual(appState.projectHomeTab, .knowledge)
        XCTAssertEqual(appState.visibleProjectHomeId(designTab: false), garden.id)
        XCTAssertNil(appState.visibleProjectHomeId(designTab: true), "the Design tab never shows a chat project's home")

        appState.showChat()
        XCTAssertEqual(appState.selectedSessionId, "open-chat", "the chat that was open is still there on the way back")
    }

    func testOpeningAnotherFolderLeavesTheHomeOfTheOneBefore() {
        let appState = MokunAppState()
        appState.surfaceMode = .code
        appState.presentProjectHome("/tmp/garden", kind: .code, tab: .settings, section: .mcp)
        appState.leaveCodeHome(unlessOf: URL(fileURLWithPath: "/tmp/garden"))
        XCTAssertEqual(appState.visibleProjectHomeId(designTab: false), "/tmp/garden")
        appState.leaveCodeHome(unlessOf: URL(fileURLWithPath: "/tmp/harbour"))
        XCTAssertNil(appState.visibleProjectHomeId(designTab: false))
    }

    func testTheSharedSpaceHasNoHomeToOpen() throws {
        let appState = MokunAppState()
        let shared = try project(ChatProject.sharedChatId)
        ProjectHomeNavigation.open(shared, appState: appState)
        XCTAssertNil(appState.projectHomeId)
    }

    func testThePanesNameTheirProjectAndTheSharedSpaceByItsOwnRoot() async throws {
        let (garden, report) = try await makeProjects()
        let shared = try project(ChatProject.sharedChatId)
        XCTAssertFalse(shared.rootPath.isEmpty)
        func scope(_ project: ChatProject?) -> ProjectPaneScope {
            ProjectHomeScope.scope(mode: .chat, project: project, shared: shared)
        }

        XCTAssertEqual(scope(ProjectHomeScope.project(design: nil, home: garden, active: report)),
                       ProjectPaneScope(settingsRoot: garden.rootPath, dataRoot: garden.rootPath),
                       "an open home speaks for its project, whichever chat is focused")
        XCTAssertEqual(scope(ProjectHomeScope.project(design: nil, home: nil, active: report)),
                       ProjectPaneScope(settingsRoot: report.rootPath, dataRoot: report.rootPath),
                       "a chat project open in the background keeps its own root for its own panes")
        XCTAssertEqual(scope(shared), ProjectPaneScope(settingsRoot: nil, dataRoot: shared.rootPath),
                       "the shared space is named by its root, never by omission")
        XCTAssertEqual(scope(nil), ProjectPaneScope(settingsRoot: nil, dataRoot: shared.rootPath))
        XCTAssertEqual(
            ProjectHomeScope.scope(mode: .code, project: garden, shared: shared),
            ProjectPaneScope(settingsRoot: nil, dataRoot: nil), "Code has one project per runtime and names none"
        )
    }

    func testTheSharedSpaceScopeIsTheSameFromEverySurface() throws {
        let shared = try project(ChatProject.sharedChatId)
        let expected = ProjectPaneScope(settingsRoot: nil, dataRoot: shared.rootPath)
        XCTAssertEqual(ProjectHomeScope.sharedSpace(shared: shared), expected)
        XCTAssertNotEqual(
            ProjectHomeScope.scope(mode: .code, project: shared, shared: shared), expected,
            "Code on its own names no data root; the Settings pages ask for the shared space explicitly"
        )
    }

    func testTheRootRidesOnTheCallItNames() {
        XCTAssertEqual(MokunAPIService.params(["count": 8], projectRoot: "/p/garden")["workspaceRoot"] as? String, "/p/garden")
        XCTAssertNil(MokunAPIService.params(["count": 8], projectRoot: nil)["workspaceRoot"])
        XCTAssertNil(MokunAPIService.params([:], projectRoot: "")["workspaceRoot"])
    }

    func testTheSwitchRoutesNameTheirLevel() {
        func scope(_ params: [String: Any]) -> String? { params["scope"] as? String }
        let app = MokunAPIService.scoped([:], root: nil, appLevel: true, write: true)
        XCTAssertEqual(scope(app), "global", "the app's own pages read and write the app level")
        XCTAssertEqual(scope(MokunAPIService.scoped([:], root: nil, appLevel: true, write: false)), "global")
        XCTAssertNil(app["workspaceRoot"])
        XCTAssertNil(scope(MokunAPIService.scoped([:], root: nil, write: true)),
                     "a code pane without a root keeps the runtime's own default")
        XCTAssertNil(scope(MokunAPIService.scoped([:], root: "/p/garden", write: false)), "a read is the merged view")
        let write = MokunAPIService.scoped(["id": "x"], root: "/p/garden", write: true)
        XCTAssertEqual(scope(write), "project", "a flip inside a project stores that project's own value")
        XCTAssertEqual(write["workspaceRoot"] as? String, "/p/garden")
        XCTAssertEqual(write["id"] as? String, "x")
    }

    func testTheCodeProjectNamesProjectWithoutAPath() {
        let key = MokunAPIService.codeProjectKey
        XCTAssertEqual(ProjectPaneScope.codeProject.settingsRoot, key)
        XCTAssertFalse(ProjectPaneScope.codeProject.isApp)
        for write in [false, true] {
            let params = MokunAPIService.scoped(["id": "x"], root: key, write: write)
            XCTAssertEqual(params["scope"] as? String, "project", "a read and a write both name the project")
            XCTAssertNil(params["workspaceRoot"], "a code runtime reads the missing root as its workspace")
        }
        XCTAssertNil(MokunAPIService.params([:], projectRoot: key)["workspaceRoot"], "the key is never sent as a path")
        let clear = MokunAPIService.settingsPatchParams([:], followingApp: [.mcpEnabled], root: key)
        XCTAssertEqual(clear["clearOverrides"] as? [String], ["mcpEnabled"])
        XCTAssertEqual(clear["scope"] as? String, "project")
        XCTAssertNil(clear["workspaceRoot"])
    }

    func testSettingsWritesClearOverridesOnlyForAProject() {
        let own = MokunAPIService.settingsPatchParams([:], followingApp: [.mcpEnabled, .skillsEnabled], root: "/p/garden")
        XCTAssertEqual(own["clearOverrides"] as? [String], ["mcpEnabled", "skillsEnabled"])
        XCTAssertEqual(own["scope"] as? String, "project")
        XCTAssertEqual(own["workspaceRoot"] as? String, "/p/garden")
        let app = MokunAPIService.settingsPatchParams(["skillsEnabled": true], followingApp: [.skillsEnabled], root: nil)
        XCTAssertNil(app["clearOverrides"], "the app level has no override to clear")
        XCTAssertEqual(app["scope"] as? String, "global")
        let plain = MokunAPIService.settingsWriteParams(["a": 1], root: "/p/garden", replaceAllowedCommands: true)
        XCTAssertEqual(plain["replaceAllowedCommands"] as? Bool, true)
    }

    func testAProjectFollowsTheAppUntilItHoldsItsOwnValue() {
        let wire: [String: Any] = [
            "mcpEnabled": ["value": true, "origin": "global"],
            "skillsEnabled": ["value": false, "origin": "project"]
        ]
        let origins = SwitchOrigins(wire: wire)
        XCTAssertEqual(origins.overridden([.mcpEnabled]), [], "the quiet note: Settings also apply here")
        XCTAssertEqual(origins.overridden([.skillsEnabled]), [.skillsEnabled],
                       "an own setting replaces that note and offers the app's again")
        XCTAssertEqual(SwitchOrigins(wire: nil), SwitchOrigins())
        XCTAssertEqual(SwitchOrigins(wire: ["mcpEnabled": ["origin": "project"]]).ownKeys, [.mcpEnabled])
    }

    func testTheAppPagesBindTheAppLevelAndNeverARoot() {
        XCTAssertEqual(ProjectPaneScope.app, ProjectPaneScope(settingsRoot: nil, dataRoot: nil, isApp: true))
        XCTAssertNotEqual(ProjectPaneScope.app, ProjectPaneScope(settingsRoot: nil, dataRoot: nil),
                          "a code pane without a root is not the app's page")
    }

    func testANewProjectOpensItsHomeWithoutTakingTheChatTab() async throws {
        let (_, report) = try await makeProjects()
        let appState = MokunAppState()
        let model = NewChatProjectModel()
        model.name = "Lisbon Trip"

        let created = try await model.create(in: store)
        ProjectHomeNavigation.open(created, appState: appState)

        XCTAssertEqual(store.activeProject?.id, report.id)
        XCTAssertEqual(appState.projectHomeId, created.id)
        XCTAssertEqual(appState.projectHomeTab, .chats)
        XCTAssertEqual(try project(created.id).name, "Lisbon Trip")
        model.reset()
        XCTAssertEqual(model.name, "")
    }

    func testProjectSettingsLandsOnGeneralAndPanesFindTheirSection() async throws {
        let (garden, report) = try await makeProjects()
        XCTAssertEqual(store.activeProject?.id, report.id)
        let appState = MokunAppState()
        appState.presentProjectHome(garden.id, tab: .settings, section: .skills)
        appState.chatProjectSettingsOpener = { pane in
            ProjectHomeNavigation.openSettings(pane: pane, appState: appState, chatProjects: self.store)
            return true
        }

        appState.presentCustomize()
        XCTAssertEqual(appState.projectHomeTab, .settings)
        XCTAssertEqual(appState.projectHomeSections.section(of: .settings, in: report.id), .general)

        let landings: [(CustomizePane, ProjectHomeSection)] = [
            (.mcp, .mcp), (.skills, .skills), (.memory, .memorySearch), (.index, .memorySearch),
            (.hooks, .general), (.security, .shell), (.docsync, .general)
        ]
        for (pane, section) in landings {
            appState.presentCustomize(pane)
            XCTAssertEqual(appState.projectHomeTab, .settings, "\(pane)")
            XCTAssertEqual(appState.projectHomeSections.section(of: .settings, in: report.id), section, "\(pane)")
        }
    }

    func testKnowledgeHoldsContentAndSettingsHoldsEverySwitch() {
        XCTAssertEqual(ProjectHomeTab.knowledge.sections(for: .chat), [.instructions, .sources, .memories])
        XCTAssertEqual(
            ProjectHomeTab.settings.sections(for: .chat),
            [.general, .mcp, .skills, .memorySearch, .shell]
        )
        XCTAssertTrue(ProjectHomeTab.chats.sections(for: .chat).isEmpty)
        XCTAssertTrue(ProjectHomeTab.files.sections(for: .chat).isEmpty)
        // Every pane that carries a switch (memory, index, MCP, skills) is a Settings section.
        for pane in CustomizePane.chatPanes {
            XCTAssertEqual(ProjectHomeSection.section(for: pane).tab, .settings, "\(pane)")
        }
        XCTAssertEqual(ProjectHomeSection.section(for: nil), .general)
    }

    func testEachTabAndProjectRemembersItsSectionInMemory() async throws {
        let (garden, report) = try await makeProjects()
        let appState = MokunAppState()
        XCTAssertEqual(appState.projectHomeSections.section(of: .knowledge, in: garden.id), .instructions)
        XCTAssertEqual(appState.projectHomeSections.section(of: .settings, in: garden.id), .general)
        XCTAssertNil(appState.projectHomeSections.section(of: .chats, in: garden.id))

        appState.presentProjectHome(garden.id, tab: .knowledge)
        appState.showProjectHomeSection(.memories)
        appState.showProjectHomeSection(.shell)
        XCTAssertEqual(appState.projectHomeTab, .settings, "a section selects its tab")

        appState.presentProjectHome(report.id, tab: .settings)
        XCTAssertEqual(appState.projectHomeSections.section(of: .settings, in: report.id), .general)
        appState.presentProjectHome(garden.id, tab: .knowledge)
        XCTAssertEqual(appState.projectHomeSections.section(of: .knowledge, in: garden.id), .memories)
        XCTAssertEqual(appState.projectHomeSections.section(of: .settings, in: garden.id), .shell)
    }

    func testTheGlancesEditLinkLandsOnTheInstructions() async throws {
        let (garden, _) = try await makeProjects()
        let appState = MokunAppState()
        appState.presentProjectHome(garden.id, tab: .chats)
        appState.showProjectHomeSection(.instructions)
        XCTAssertEqual(appState.projectHomeTab, .knowledge)
        XCTAssertEqual(appState.projectHomeSections.section(of: .knowledge, in: garden.id), .instructions)
    }

    func testTheSectionListNeedsTheSettingsWindowsWidth() {
        XCTAssertTrue(ProjectHomeLayout.showsSectionList(contentWidth: 984))
        XCTAssertTrue(ProjectHomeLayout.showsSectionList(contentWidth: ProjectHomeLayout.twoColumnMinimumWidth))
        XCTAssertFalse(ProjectHomeLayout.showsSectionList(contentWidth: ProjectHomeLayout.twoColumnMinimumWidth - 1))
    }

    func testLinkedProjectMemoryStillSavesFromTheSettingsTab() async throws {
        let (garden, report) = try await makeProjects()
        let model = makeModel(for: garden)

        model.toggleMemoryLink(to: report)
        try await waitUntil { (try? project(garden.id))?.memoryLinkIds == [report.id] }

        model.toggleMemoryLink(to: report)
        try await waitUntil { (try? project(garden.id))?.memoryLinkIds == [] }
    }

    func testAChatProjectsSettingsEntryPointsGoThroughTheWindowsOpener() {
        let appState = MokunAppState()
        var asked: [CustomizePane?] = []
        appState.chatProjectSettingsOpener = { pane in asked.append(pane); return true }
        appState.presentCustomize(.skills)
        XCTAssertEqual(asked, [.skills])
        XCTAssertNil(appState.presentedModal, "the home opens instead of the Settings window")

        appState.chatProjectSettingsOpener = { _ in false }
        appState.presentCustomize(.mcp)
        XCTAssertEqual(appState.presentedModal, .settings, "the Design tab keeps listing its open design's panes")

        appState.dismissModal()
        let savedMode = appState.surfaceMode
        defer { appState.surfaceMode = savedMode }
        appState.surfaceMode = .code
        appState.lastCodeWorkspacePath = nil
        appState.presentCustomize(.mcp)
        XCTAssertNil(appState.presentedModal, "a Code tab with no folder has no project: the app's page opens")
        XCTAssertEqual(appState.visibleChatDestination(designTab: false), .connectors)
    }

    func testTheSharedSpaceOpensItsSettingsPageInsteadOfAHome() throws {
        let shared = try XCTUnwrap(store.project(with: ChatProject.sharedChatId))
        for pane in [CustomizePane.memory, .index, nil] {
            let appState = MokunAppState()
            ProjectHomeNavigation.openSettings(pane: pane, appState: appState, chatProjects: store)
            XCTAssertEqual(store.activeProject?.id, shared.id)
            XCTAssertEqual(appState.presentedModal, .settings)
            XCTAssertEqual(appState.settingsLanding, .app(.memory), "\(String(describing: pane))")
            XCTAssertNil(appState.projectHomeId)
        }
        for (pane, page) in [(CustomizePane.skills, ChatDestination.skills), (.mcp, .connectors)] {
            let appState = MokunAppState()
            ProjectHomeNavigation.openSettings(pane: pane, appState: appState, chatProjects: store)
            XCTAssertNil(appState.presentedModal, "the app's page opens in the main area")
            XCTAssertEqual(appState.visibleChatDestination(designTab: false), page, "\(pane)")
            XCTAssertNil(appState.projectHomeId)
        }
    }

    // MARK: Counts

    func testTheTabsCountChatsAndFilesOnly() {
        XCTAssertEqual(ProjectHomeTab.chats.label(chatCount: 4, fileCount: 9), "\(ProjectHomeTab.chats.title) 4")
        XCTAssertEqual(ProjectHomeTab.files.label(chatCount: 4, fileCount: 9), "\(ProjectHomeTab.files.title) 9")
        XCTAssertEqual(ProjectHomeTab.chats.label(chatCount: 0, fileCount: 0), ProjectHomeTab.chats.title)
        XCTAssertEqual(ProjectHomeTab.files.label(chatCount: 0, fileCount: 0), ProjectHomeTab.files.title)
        XCTAssertEqual(ProjectHomeTab.knowledge.label(chatCount: 4, fileCount: 9), ProjectHomeTab.knowledge.title)
        XCTAssertEqual(ProjectHomeTab.settings.label(chatCount: 4, fileCount: 9), ProjectHomeTab.settings.title)
    }

    func testTheChatsTabListsOnlyThatProjectsChats() throws {
        let alpha = ChatProject(
            id: "alpha", name: "Alpha", summary: "", instructions: nil, pinned: nil, rootPath: "/p/alpha",
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: []
        )
        let beta = ChatProject(
            id: "beta", name: "Beta", summary: "", instructions: nil, pinned: nil, rootPath: "/p/beta",
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: []
        )
        func chat(_ id: String, project: String?, root: String) -> SessionSummary {
            SessionSummary(
                id: id, title: id, updatedAt: SessionSummary.nowMillis, messageCount: 2, projectName: nil,
                workspaceRoot: root, projectId: project
            )
        }
        let tree = ChatProjectTree.build(
            sessions: [
                chat("a1", project: "alpha", root: "/p/alpha"),
                chat("b1", project: "beta", root: "/p/beta"),
                chat("a2", project: "alpha", root: "/p/alpha"),
                chat("s1", project: ChatProject.sharedChatId, root: "/p/shared")
            ],
            projects: [alpha, beta, .sharedChatPlaceholder(rootPath: "/p/shared")]
        )
        XCTAssertEqual(Set(tree.sessions(ofProject: "alpha").map(\.id)), ["a1", "a2"])
        XCTAssertEqual(tree.sessions(ofProject: "beta").map(\.id), ["b1"])
        XCTAssertTrue(tree.sessions(ofProject: "gamma").isEmpty)
    }

    func testTheGlanceReadsInstructionsAndNamesTheKeptFiles() throws {
        let garden = ChatProject(
            id: "g", name: "Garden", summary: "", instructions: nil, pinned: nil, rootPath: "/p/g",
            createdAt: 1, updatedAt: 1,
            documents: [ChatProjectDocument(id: "d", name: "beds.pdf", originalPath: "", storedPath: "d", sizeBytes: 1, createdAt: 1)],
            readOnlyPaths: [ChatProjectReadOnlyPath(id: "r", label: "Seeds", path: "/s", enabled: true, isDirectory: true, createdAt: 1)]
        )
        let empty = ProjectHomeGlance(project: garden, instructions: " \n ", memoryCount: nil, indexStatus: nil, libraryEntries: [])
        XCTAssertNil(empty.instructionPreview)
        XCTAssertNil(empty.indexState)
        XCTAssertEqual(empty.contextFileCount, 1)
        XCTAssertEqual(empty.readOnlyPathCount, 1)
        let written = ProjectHomeGlance(project: garden, instructions: "Answer in short sentences.\n", memoryCount: 3, indexStatus: nil, libraryEntries: [])
        XCTAssertEqual(written.instructionPreview, "Answer in short sentences.")
        XCTAssertEqual(written.memoryCount, 3)
    }

    func testAnIndexThatHoldsFilesIsNotFailedByOneUnreadableFile() {
        let project = ChatProject(
            id: "g", name: "Garden", summary: "", instructions: nil, pinned: nil, rootPath: "/p/g",
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [])
        func state(files: Int, error: String?) -> ProjectHomeGlance.IndexState? {
            let status = MokunAPIService.ProjectKnowledgeStatus(
                available: true, enabled: true, fileCount: files, chunkCount: files,
                lastIndexedAt: nil, lastError: error, sources: nil, other: nil)
            return ProjectHomeGlance(
                project: project, instructions: "", memoryCount: nil, indexStatus: status, libraryEntries: []
            ).indexState
        }
        XCTAssertEqual(state(files: 12, error: "Document content does not match its .jpg file type."), .files(12))
        XCTAssertEqual(state(files: 0, error: "disk full"), .failed)
        XCTAssertEqual(state(files: 0, error: nil), .files(0))
    }

    // MARK: Saving

    private func makeModel(for project: ChatProject, debounce: Duration = .milliseconds(20)) -> ProjectHomeModel {
        let model = ProjectHomeModel(projectId: project.id, debounce: debounce)
        model.attach(store)
        return model
    }

    func testNameAndPurposeSaveAfterAShortPause() async throws {
        let (garden, _) = try await makeProjects()
        let model = makeModel(for: garden)
        XCTAssertEqual(model.name, "Garden Planner")
        model.name = "Garden Planner 2"
        model.summary = "Beds, seeds and compost"
        XCTAssertTrue(runtime.updates.isEmpty, "nothing is written while the person is still typing")

        try await waitUntil { !runtime.updates.isEmpty }
        let sent = try XCTUnwrap(runtime.updates.last).fields
        XCTAssertEqual(sent["name"] as? String, "Garden Planner 2")
        XCTAssertEqual(sent["summary"] as? String, "Beds, seeds and compost")
        XCTAssertNil(sent["instructions"], "a field that was not edited is not written")
        XCTAssertEqual(try project(garden.id).name, "Garden Planner 2")
        try await waitUntil { !model.hasUnsavedEdit }
    }

    func testLeavingFlushesTheEditAtOnce() async throws {
        let (garden, _) = try await makeProjects()
        let model = makeModel(for: garden, debounce: .seconds(60))
        model.instructions = "Always cite the seed catalog."
        XCTAssertTrue(model.hasUnsavedEdit)

        await model.flush()

        XCTAssertEqual(runtime.updates.last?.fields["instructions"] as? String, "Always cite the seed catalog.")
        XCTAssertFalse(model.hasUnsavedEdit)
        XCTAssertEqual(try project(garden.id).instructions, "Always cite the seed catalog.")
    }

    func testAnEmptyNameIsNeverWrittenAndFallsBackOnLeaving() async throws {
        let (garden, _) = try await makeProjects()
        let model = makeModel(for: garden, debounce: .seconds(60))
        model.name = "   "

        await model.flush()

        XCTAssertTrue(runtime.updates.allSatisfy { $0.fields["name"] == nil })
        XCTAssertEqual(model.name, "Garden Planner")
        XCTAssertFalse(model.hasUnsavedEdit)
    }

    func testAnAgentsEditToAnotherFieldSurvivesAndTheDraftFollowsIt() async throws {
        let (garden, _) = try await makeProjects()
        let model = makeModel(for: garden, debounce: .seconds(60))
        model.name = "Garden"
        runtime.setInstructions(of: garden.id, "Use metric units.")
        await store.refresh()
        model.adopt(try project(garden.id))
        XCTAssertEqual(model.instructions, "Use metric units.", "an untouched field follows the record")
        XCTAssertEqual(model.name, "Garden", "a field in the middle of an edit does not")

        await model.flush()
        XCTAssertNil(runtime.updates.last?.fields["instructions"])
        XCTAssertEqual(try project(garden.id).instructions, "Use metric units.")
    }

    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0..<200 {
            if condition() { return }
            try await Task.sleep(for: .milliseconds(10))
        }
        XCTFail("condition was not reached")
    }
}

/// An in-memory runtime that applies what the home writes.
@MainActor
private final class HomeRuntimeFake: ChatProjectAdministering {
    private let root: URL
    private var records: [ChatProject]
    private(set) var updates: [(id: String, fields: [String: Any])] = []
    var projectCount: Int { records.count }

    init(root: URL) {
        self.root = root
        records = [.sharedChatPlaceholder(rootPath: MokunAppPaths.chatWorkspaceURL(under: root).path)]
    }

    func setInstructions(of id: String, _ text: String) {
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        records[index].instructions = text
    }

    func listChatProjectRecords() async throws -> [ChatProject] { records }

    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String {
        let id = "project-\(records.count)"
        records.insert(
            ChatProject(
                id: id, name: name, summary: summary, instructions: nil, pinned: nil, icon: icon, color: color,
                rootPath: root.appendingPathComponent("Chat Projects/Projects/\(id)").path,
                createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [], design: design
            ),
            at: 0
        )
        return id
    }

    func updateChatProject(id: String, fields: [String: Any]) async throws {
        updates.append((id, fields))
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        if let name = fields["name"] as? String { records[index].name = name }
        if let summary = fields["summary"] as? String { records[index].summary = summary }
        if let instructions = fields["instructions"] as? String { records[index].instructions = instructions }
        if let links = fields["memoryLinks"] as? [String] { records[index].memoryLinks = links }
    }

    func duplicateChatProject(id: String) async throws -> String { id }
    func attachChatProjectDocument(id: String, path: String) async throws {}
    func removeChatProjectDocument(id: String, storedPath: String) async throws {}
    func attachChatProjectReadOnlyPath(id: String, path: String) async throws {}
    func rebuildChatProjectIndex() async throws -> Int { records.count }
    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool { true }
}
