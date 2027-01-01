import SwiftUI
import XCTest
@testable import Mokun

final class SettingsDestinationTests: XCTestCase {
    func testSecurityPaneHasNoEntryInTheProjectGroup() {
        for mode in MokunSurfaceMode.allCases {
            XCTAssertFalse(SettingsProjectGroup.panes(for: mode).contains(.security))
        }
        XCTAssertEqual(SettingsProjectGroup.panes(for: .chat, onDesignTab: true), [.memory, .index, .mcp, .skills])
        XCTAssertEqual(SettingsProjectGroup.panes(for: .code), [], "a code workspace's panes sit on its home")
    }

    func testOnlyAnOpenDesignListsAProjectGroup() {
        XCTAssertEqual(SettingsProjectGroup.panes(for: .chat), [])
        XCTAssertNil(SettingsProjectGroup.firstLanding(for: .chat))
        XCTAssertTrue(SettingsProjectGroup.panes(for: .code).isEmpty)
        XCTAssertFalse(SettingsProjectGroup.panes(for: .chat, onDesignTab: true).isEmpty)
    }

    func testProjectPaneLandsOnItsOwnPage() {
        let landing = SettingsLanding.project(.mcp)
        XCTAssertEqual(landing.destination, .project(.mcp))
    }

    func testSecurityPaneLandsOnShellAndSecurity() {
        XCTAssertEqual(SettingsLanding.project(.security).destination, .app(.shell))
        XCTAssertEqual(SettingsLanding.app(.shell), SettingsLanding(destination: .app(.shell)))
    }

    func testCustomizeEntryOpensTheFirstProjectPane() {
        XCTAssertNil(SettingsProjectGroup.firstLanding(for: .code))
        XCTAssertEqual(SettingsProjectGroup.firstLanding(for: .chat, onDesignTab: true), .project(.memory))
    }

    func testSearchHitsLandOnTheirPage() {
        let sandbox = SettingsSearchIndex.customizeHits(matching: "sandbox", for: .code)
        XCTAssertEqual(sandbox.first?.landing, SettingsLanding(destination: .app(.shell)))
        let rerank = SettingsSearchIndex.customizeHits(matching: "reranker", for: .code)
        XCTAssertEqual(rerank.first?.landing, SettingsLanding(destination: .project(.index)))
        let prefix = SettingsSearchIndex.hits(matching: "allowlist")
        XCTAssertEqual(prefix.first?.landing, SettingsLanding(destination: .app(.shell)))
    }

    func testProjectNameFollowsTheSidebarHeader() {
        XCTAssertEqual(
            SettingsProjectGroup.projectName(mode: .code, openDesign: nil, chatProject: "Ignored", workspaceRoot: "/work/atlas-app"),
            "atlas-app"
        )
        XCTAssertEqual(
            SettingsProjectGroup.projectName(mode: .chat, openDesign: nil, chatProject: "Garden plans", workspaceRoot: "/work/atlas-app"),
            "Garden plans"
        )
        XCTAssertEqual(
            SettingsProjectGroup.projectName(mode: .chat, openDesign: "Landing page", chatProject: "Garden plans", workspaceRoot: nil),
            "Landing page"
        )
        XCTAssertNil(SettingsProjectGroup.projectName(mode: .code, openDesign: nil, chatProject: nil, workspaceRoot: ""))
        XCTAssertNil(SettingsProjectGroup.projectName(mode: .chat, openDesign: nil, chatProject: "", workspaceRoot: "/work"))
    }

    func testGroupLabelNamesTheProjectOrFallsBack() {
        XCTAssertTrue(SettingsProjectGroup.label(projectName: "atlas-app").contains("atlas-app"))
        XCTAssertEqual(SettingsProjectGroup.label(projectName: nil), SettingsProjectGroup.thisProjectTitle)
    }

    @MainActor
    func testPresentCustomizeLeavesALandingForTheWindow() {
        let state = MokunAppState()
        // The state reads the machine's defaults: a remembered code folder would open its home instead of the window.
        let savedPath = state.lastCodeWorkspacePath
        let savedMode = state.surfaceMode
        defer {
            state.lastCodeWorkspacePath = savedPath
            state.surfaceMode = savedMode
        }
        state.lastCodeWorkspacePath = nil
        state.surfaceMode = .chat
        state.presentCustomize(.security)
        XCTAssertEqual(state.presentedModal, .settings)
        XCTAssertEqual(state.settingsLanding, .project(.security))
        state.settingsLanding = nil
        state.presentCustomize()
        XCTAssertEqual(state.settingsLanding, .project(.memory))
        state.settingsLanding = nil
        state.presentSettings(.voice)
        XCTAssertEqual(state.settingsLanding, .app(.voice))
    }

    func testResumedKeepsAPageTheSurfaceOffersAndDropsOthers() {
        XCTAssertNil(SettingsLanding.resumed(nil, mode: .code))
        XCTAssertEqual(SettingsLanding.resumed(.app(.voice), mode: .code), .app(.voice))
        let pane = SettingsProjectGroup.panes(for: .chat, onDesignTab: true).first!
        XCTAssertEqual(SettingsLanding.resumed(.project(pane), mode: .chat), .project(pane))
        let foreign = Set(CustomizePane.chatPanes).subtracting(CustomizePane.codePanes).first
        if let foreign { XCTAssertNil(SettingsLanding.resumed(.project(foreign), mode: .code)) }
    }

    @MainActor
    func testPresentSettingsWithoutCategoryReopensWhereTheUserWas() {
        let state = MokunAppState()
        state.presentSettings()
        XCTAssertNil(state.settingsLanding, "first open: the window's own first page")
        state.lastSettingsLanding = .app(.voice)
        state.presentSettings()
        XCTAssertEqual(state.settingsLanding, .app(.voice))
        state.presentSettings(.keyboard)
        XCTAssertEqual(state.settingsLanding, .app(.keyboard))
    }

    /// The start screen has no runtime and no dialog host. The chat storage is a file here, so the launch the
    /// command asks for stops at its first step and reports that.
    @MainActor
    func testSettingsOnTheStartScreenOpensASpaceInsteadOfNothing() async throws {
        let blocked = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-start-settings-\(UUID().uuidString)")
        try Data().write(to: blocked)
        defer { try? FileManager.default.removeItem(at: blocked) }
        let state = MokunAppState()
        let savedMode = state.surfaceMode
        defer { state.surfaceMode = savedMode }
        state.surfaceMode = .chat
        let runtime = RuntimeManager()
        state.presentedModal = .image(path: "left-over.png")
        let view = WelcomeView()
            .environment(state)
            .environment(runtime)
            .environment(RecentProjectsStore(defaults: InMemoryDefaults()))
            .environment(ChatProjectStore(appSupportRoot: blocked, defaults: InMemoryDefaults()))
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 960, height: 700), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: view)
        window.orderFrontRegardless()
        defer { window.close() }

        try await waitUntil("a dialog of an ended runtime is dropped") { state.presentedModal == nil }
        XCTAssertNil(runtime.errorMessage)
        state.presentSettings(.voice)
        try await waitUntil("the command reaches the launch") { runtime.errorMessage != nil }
        XCTAssertNil(state.presentedModal, "nothing waits invisibly for a space that did not open")

        // A warm runtime: the page is still in the window when the space is up and shows its dialog.
        runtime.state = .running
        state.presentSettings(.voice)
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(state.presentedModal, .settings, "the page leaves the shell's dialog alone")
    }

    /// The chat list closes dialogs when another chat is shown. The first chat after a connect is no switch.
    @MainActor
    func testTheFirstChatAfterAConnectLeavesADialogOpen() async throws {
        let state = MokunAppState()
        let service = MokunAPIService.shared
        service.settleOptimisticSwitch()
        service.currentState = nil
        defer { service.currentState = nil }
        func show(_ id: String) throws {
            var chat = try JSONDecoder().decode(AgentState.self, from: PreviewFixtures.data(named: "state"))
            chat.sessionId = id
            service.currentState = chat
        }
        let list = Color.clear.modifier(SessionListWiring(viewModel: SessionListViewModel()))
            .environment(state)
            .environment(service)
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200), styleMask: [.titled], backing: .buffered, defer: false)
        window.isReleasedWhenClosed = false
        window.contentView = NSHostingView(rootView: list)
        window.orderFrontRegardless()
        defer { window.close() }
        try await Task.sleep(for: .milliseconds(100))

        state.presentSettings(.voice)
        try show("s1")
        try await waitUntil("the list follows the first chat") { state.selectedSessionId == "s1" }
        XCTAssertEqual(state.presentedModal, .settings)
        try show("s2")
        try await waitUntil("another chat closes the dialog") { state.selectedSessionId == "s2" && state.presentedModal == nil }
    }

    @MainActor
    private func waitUntil(_ what: String, _ condition: () -> Bool) async throws {
        let deadline = ContinuousClock.now + .seconds(10)
        while !condition() {
            guard ContinuousClock.now < deadline else { return XCTFail("timed out: \(what)") }
            try await Task.sleep(for: .milliseconds(20))
        }
    }

    // MARK: Memory & search

    func testThePagesComeInTheDocumentedOrder() {
        let all = SettingsCategory.allCases
        XCTAssertEqual(all, [
            .general, .appearance, .keyboard, .voice, .providers, .personalization, .memory, .chats,
            .activeTools, .webSearch, .shell, .languageServers, .companion, .dataImport, .backup, .advanced
        ])
        XCTAssertEqual(SettingsCategory.groups.flatMap(\.self), all, "every page sits in one group, in display order")
        XCTAssertEqual(SettingsCategory.webSearch.title, "Web & browser")
        XCTAssertEqual(all.firstIndex(of: .dataImport)! + 1, all.firstIndex(of: .backup))
        XCTAssertEqual(all.filter(\.speaksForSharedSpace), [.memory, .dataImport])
        XCTAssertEqual(all.filter(\.hasOwnColumn), [.memory, .dataImport])
    }

    func testOnlySkillsAndMcpHaveAnAppPageOutsideSettings() {
        XCTAssertEqual(ChatDestination.appPage(for: .skills), .skills)
        XCTAssertEqual(ChatDestination.appPage(for: .mcp), .connectors)
        for pane in [CustomizePane.memory, .index, .security] { XCTAssertNil(ChatDestination.appPage(for: pane), "\(pane)") }
        XCTAssertNil(ChatDestination.appPage(for: nil))
    }

    @MainActor
    func testTheAppScopeHoldsOnSkillsAndConnectorsOnEveryTab() {
        let savedMode = MokunAppState().surfaceMode
        defer { MokunAppState().surfaceMode = savedMode }
        for mode in [MokunSurfaceMode.chat, .code] {
            let state = MokunAppState()
            state.surfaceMode = mode
            XCTAssertNil(state.visibleChatDestination(designTab: false)?.speaksForApp)
            state.presentSettings(.keyboard)
            state.presentAppPage(.skills)
            XCTAssertNil(state.presentedModal, "the page replaces the Settings window")
            XCTAssertEqual(state.visibleChatDestination(designTab: false), .skills, "\(mode)")
            XCTAssertEqual(state.visibleChatDestination(designTab: false)?.speaksForApp, true)
            state.presentAppPage(.connectors)
            XCTAssertEqual(state.visibleChatDestination(designTab: false)?.speaksForApp, true)
            state.presentAgents()
            XCTAssertEqual(state.visibleChatDestination(designTab: false)?.speaksForApp, false, "another page restores the normal scope")
            state.presentAppPage(.skills)
            XCTAssertNil(state.visibleChatDestination(designTab: true), "the Design tab shows no page")
            state.showChat()
            XCTAssertNil(state.visibleChatDestination(designTab: false))
        }
    }

    @MainActor
    func testAHomeShowsOnlyOnTheTabOfItsKind() {
        let savedMode = MokunAppState().surfaceMode
        defer { MokunAppState().surfaceMode = savedMode }
        let state = MokunAppState()
        state.surfaceMode = .chat
        state.presentProjectHome("garden-planner-1a2b3c")
        XCTAssertEqual(state.visibleProjectHomeId(designTab: false), "garden-planner-1a2b3c")

        state.surfaceMode = .code
        XCTAssertNil(state.visibleChatDestination(designTab: false), "Code never reads a chat project's id as a folder")
        XCTAssertNil(state.visibleProjectHomeId(designTab: false))

        state.surfaceMode = .chat
        XCTAssertEqual(state.visibleProjectHomeId(designTab: false), "garden-planner-1a2b3c", "back on Chat the home is still open")

        state.surfaceMode = .code
        state.presentProjectHome("/tmp/garden-app", kind: .code)
        XCTAssertEqual(state.visibleProjectHomeId(designTab: false), "/tmp/garden-app")
        state.surfaceMode = .chat
        XCTAssertNil(state.visibleChatDestination(designTab: false), "Chat never reads a folder as a chat project")
    }

    @MainActor
    func testTheSidebarOffersSkillsAndConnectorsOnChatAndCode() {
        let savedMode = MokunAppState().surfaceMode
        defer { MokunAppState().surfaceMode = savedMode }
        let state = MokunAppState()
        state.surfaceMode = .chat
        XCTAssertEqual(state.chatDestinationRows, [.library, .agents, .skills, .connectors])
        state.surfaceMode = .code
        XCTAssertEqual(state.chatDestinationRows, [.agents, .skills, .connectors])
        XCTAssertEqual(ChatDestination.skills.title, "Skills & Plugins")
        XCTAssertEqual(ChatDestination.connectors.title, "Connectors")
    }

    @MainActor
    func testTheSharedScopeHoldsOnlyOnTheMemoryPageOfTheChatTab() {
        let savedMode = MokunAppState().surfaceMode
        defer { MokunAppState().surfaceMode = savedMode }
        let chat = MokunAppState()
        chat.surfaceMode = .chat
        XCTAssertFalse(chat.settingsSpeaksForSharedSpace)
        chat.presentSettings(.memory)
        XCTAssertTrue(chat.settingsSpeaksForSharedSpace)
        chat.presentSettings(.keyboard)
        XCTAssertFalse(chat.settingsSpeaksForSharedSpace)
        chat.dismissModal()
        chat.settingsPage = .app(.memory)
        XCTAssertFalse(chat.settingsSpeaksForSharedSpace, "a stale page without the window changes nothing")

        let code = MokunAppState()
        code.surfaceMode = .code
        code.presentSettings(.memory)
        XCTAssertFalse(code.settingsSpeaksForSharedSpace, "the code runtime cannot answer for the shared space")
    }

    func testMemoryIsLiveOnTheChatTabOnceItsRuntimeServesAndTheCodeTabPointsToTheProject() {
        XCTAssertEqual(SharedSpacePageAccess.resolve(surfaceMode: .chat, runtimeServesChat: true), .live)
        XCTAssertEqual(SharedSpacePageAccess.resolve(surfaceMode: .chat, runtimeServesChat: false), .starting)
        XCTAssertEqual(SharedSpacePageAccess.resolve(surfaceMode: .code, runtimeServesChat: false), .belongsToChat)
        XCTAssertEqual(SharedSpacePageAccess.resolve(surfaceMode: .code, runtimeServesChat: true), .belongsToChat,
                       "a warm chat runtime beside the code one is not the one the window talks to")
    }

    @MainActor
    func testTheCodeTabMemoryNoteOpensTheCodeProjectsMemory() {
        let state = MokunAppState()
        let saved = state.lastCodeWorkspacePath
        let savedMode = state.surfaceMode
        defer {
            state.lastCodeWorkspacePath = saved
            state.surfaceMode = savedMode
        }
        state.surfaceMode = .code
        state.lastCodeWorkspacePath = "/Users/user/Developer/notes-app"
        state.presentSettings(.memory)
        state.presentCustomize(.memory)
        let home = SessionListCatalog.standardizedRoot("/Users/user/Developer/notes-app")
        XCTAssertNil(state.presentedModal, "Settings closes")
        XCTAssertEqual(state.projectHomeId, home)
        XCTAssertEqual(state.projectHomeSections.section(of: .settings, in: home), .memorySearch)
    }

    func testSettingsSearchFindsTheSharedSpacePages() {
        let expectations: [(String, SettingsCategory)] = [
            ("remember", .memory), ("documents", .memory), ("knowledge", .memory)
        ]
        for (query, category) in expectations {
            XCTAssertTrue(SettingsSearchIndex.categories(matching: query).contains(category), query)
        }
    }

    func testTheWindowResumesOnTheSharedSpacePagesInEveryMode() {
        for mode in MokunSurfaceMode.allCases {
            for page in [SettingsCategory.memory, .dataImport] {
                XCTAssertEqual(SettingsLanding.resumed(.app(page), mode: mode), .app(page))
            }
        }
    }
}
