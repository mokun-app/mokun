import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of the Chat tab's sidebar (the project tree), the Move sheet and, for comparison, the Code
/// tab's sidebar, light + dark, from the real `ContentView` in an offscreen window. Skipped unless the runner
/// gets `MOKUN_VISUAL_SNAPSHOT_DIR` (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR=<dir>` from xcodebuild). Every
/// name, path and chat is invented; nothing leaves the test host.
@MainActor
final class ChatSidebarSnapshotTests: XCTestCase {
    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func render(_ scenario: SidebarScenario, name: String) async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            // An in-memory store: the render never lists the folders the person on this Mac opened.
            let world = try SidebarWorld(scheme: scheme, scenario: scenario, recentProjects: RecentProjectsStore(defaults: InMemoryDefaults()))
            try await world.write(to: dir, name: name, scheme: scheme)
            world.close()
        }
    }

    /// Three projects (one pinned, one with a chat running while collapsed, the open chat's project unfolded)
    /// and three loose chats.
    func testRenderThreeProjects() async throws {
        try await render(.threeProjects, name: "chat-sidebar-a-three-projects")
    }

    /// The Archive row for archived projects, and a folded automation marked by its older run that needs the person.
    func testRenderArchivedProjectsRowAndFoldedAutomation() async throws {
        try await render(.archivedAndFolded, name: "chat-sidebar-e-archived-fold")
    }

    func testRenderArchivePageWithProjects() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(scheme: scheme, scenario: .archivedAndFolded) { $0.presentArchive() }
            try await world.writeWindow(to: dir, name: "chat-archived-projects-list", scheme: scheme)
            world.close()
        }
    }

    /// Nine projects, so the list is cut at "Show 4 more", with attention on several.
    func testRenderManyProjects() async throws {
        try await render(.manyProjects, name: "chat-sidebar-b-many-projects")
    }

    /// The three projects with a collapsed project that needs the person: every marker of the sidebar hierarchy.
    func testRenderHierarchy() async throws {
        try await render(.hierarchy, name: "chat-sidebar-f-hierarchy")
    }

    /// No project yet, several loose chats.
    func testRenderNoProjectsSomeChats() async throws {
        try await render(.noProjectsSomeChats, name: "chat-sidebar-g-no-projects-chats")
    }

    /// A brand-new install: no project, no chat.
    func testRenderNothingYet() async throws {
        try await render(.nothingYet, name: "chat-sidebar-h-nothing-yet")
    }

    /// Projects, and every chat lives inside one.
    func testRenderProjectsWithoutLooseChats() async throws {
        try await render(.projectsWithoutLooseChats, name: "chat-sidebar-i-no-loose-chats")
    }

    /// An unfolded project that has no chat yet, beside one that has.
    func testRenderExpandedEmptyProject() async throws {
        try await render(.expandedEmptyProject, name: "chat-sidebar-j-expanded-empty")
    }

    /// The Design tab's sidebar: a pinned folder with its open design, an unfolded folder without designs, a folded
    /// folder, and loose designs.
    func testRenderDesignTab() async throws {
        try await render(.designTab, name: "design-sidebar-a-tree")
    }

    /// The Code tab's sidebar, to show it is unchanged.
    func testRenderCodeTab() async throws {
        try await render(.codeTab, name: "code-sidebar-d")
    }

    /// The Code tab before any folder is open.
    func testRenderCodeTabEmpty() async throws {
        try await render(.codeEmpty, name: "code-sidebar-e-empty")
    }

    func testRenderMoveSheet() async throws {
        let dir = try outputDirectory()
        let projects = SidebarScenario.threeProjects.chatProjects
        let session = SidebarScenario.threeProjects.sessions.first { $0.id == "chat-open" }!
        let draft = ChatSessionMoveModel.Draft(
            session: session, sourceProjectId: "garden", targetProjectId: "report", copyMemories: true
        )
        for (suffix, failure) in [("", nil), ("-refused", String?.some(SessionMoveRefusal.sessionRunning.text(runtimeError: "")))] {
            for scheme in [ColorScheme.light, .dark] {
                let sheet = ChatSessionMoveSheet(
                    draft: draft, projects: projects, isMoving: false, failureText: failure,
                    onSelect: { _ in }, onCopyMemories: { _ in }, onCancel: {}, onMove: {}
                )
                try await Self.writeSheet(sheet, to: dir, name: "chat-move-sheet\(suffix)", scheme: scheme)
            }
        }
    }

    private static func writeSheet(_ sheet: some View, to dir: URL, name: String, scheme: ColorScheme) async throws {
        let host = NSHostingView(rootView: AnyView(sheet.environment(\.colorScheme, scheme)))
        host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        host.frame = NSRect(origin: .zero, size: host.fittingSize)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = host.appearance
        window.contentView = host
        try await Task.sleep(for: .milliseconds(400))
        host.layoutSubtreeIfNeeded()
        host.display()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
        try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }
}

/// What a render shows: the project index, the chat rows of every project and the runtime's live facts.
struct SidebarScenario {
    struct Project {
        var id: String
        var name: String
        var icon: String
        var color: String
        var pinned = false
        var updatedAt: TimeInterval
        var summary = ""
        var instructions: String?
        var documents: [String] = []
        var readOnlyPaths: [String] = []
        /// The project's working folder (a path); nil names none.
        var workingFolder: String?
        /// Seconds since the epoch when it was archived; nil: not archived.
        var archivedAt: TimeInterval?
        /// Design tab: the output type makes this record a design; `designFolder` names its folder (nil: loose).
        var outputType: String?
        var designFolder: String?
    }

    struct DesignFolderSpec {
        var id: String
        var name: String
        var icon: String
        var color: String
        var pinned = false
    }

    struct Chat {
        var id: String
        var title: String
        /// Nil: a chat of the shared space.
        var project: String?
        var ageMinutes: Double
        var pinned = false
        /// The automation this chat is a run of; nil for a chat the person started.
        var automation: String?
        /// Code tab: the chat's branch and, for a worktree chat, its worktree folder.
        var branch: String?
        var worktree: String?
    }

    var projects: [Project]
    var chats: [Chat]
    var openChat = "chat-open"
    var running: Set<String> = []
    var needsYou: Set<String> = []
    var unseen: Set<String> = []
    var surface = "chat"
    /// Design tab: the folders of the sidebar tree, the design that is open and the folders unfolded.
    var designFolders: [DesignFolderSpec] = []
    var designTab = false
    var openDesign: String?
    var expandedDesignFolders: [String] = []
    /// Projects unfolded before the first frame.
    var expanded: [String] = []
    /// The folder of the attached code workspace.
    var codeRootPath = SidebarScenario.codeRoot
    /// The open chat's transcript: (role, text) pairs.
    var openMessages: [(role: String, text: String)] = []
    /// Code tab: the parent folder the other workspaces (a chat's `project`) live in.
    static let developerRoot = "/Users/alice/Developer"

    static let projectsRoot = "/Users/alice/Library/Application Support/mokun/Chat Projects/Projects"
    static let sharedRoot = "/Users/alice/Library/Application Support/mokun/Chat Workspace"
    static let codeRoot = "/Users/alice/Developer/seedling"

    func root(of project: String?) -> String {
        if surface == "code" { return project.map { "\(Self.developerRoot)/\($0)" } ?? codeRootPath }
        return project.map { "\(Self.projectsRoot)/\($0)" } ?? Self.sharedRoot
    }

    var chatProjects: [ChatProject] {
        projects.map { scenario -> ChatProject in
            var record = ChatProject(
                id: scenario.id, name: scenario.name, summary: scenario.summary, instructions: scenario.instructions,
                pinned: scenario.pinned ? true : nil, icon: scenario.icon, color: scenario.color,
                rootPath: root(of: scenario.id), createdAt: 1, updatedAt: scenario.updatedAt,
                documents: scenario.documents.map {
                    ChatProjectDocument(id: $0, name: $0, originalPath: "", storedPath: "documents/\($0)", sizeBytes: 240_000, createdAt: 1)
                },
                readOnlyPaths: scenario.readOnlyPaths.map {
                    ChatProjectReadOnlyPath(id: $0, label: ($0 as NSString).lastPathComponent, path: $0, enabled: true, isDirectory: true, createdAt: 1)
                }
            )
            record.workingFolder = scenario.workingFolder.map { ChatProjectWorkingFolder(path: $0, createdAt: 1) }
            record.archivedAt = scenario.archivedAt
            record.design = scenario.outputType.map { ChatProjectDesign(outputType: $0, folderId: scenario.designFolder) }
            return record
        } + [ChatProject.sharedChatPlaceholder(rootPath: Self.sharedRoot)]
    }

    var sessions: [SessionSummary] {
        let now = SessionSummary.nowMillis
        return chats.map { chat in
            let project = projects.first { $0.id == chat.project }
            return SessionSummary(
                id: chat.id, title: chat.title, updatedAt: now - chat.ageMinutes * 60_000, messageCount: 4,
                projectName: surface == "code" ? URL(fileURLWithPath: root(of: chat.project)).lastPathComponent : (project?.name ?? "Mokun Chat"),
                workspaceRoot: root(of: chat.project),
                gitBranch: chat.branch,
                worktreePath: chat.worktree,
                pinnedAt: chat.pinned ? now : nil,
                origin: chat.automation.map { SessionRunOrigin(agent: $0, trigger: "schedule", scheduledFor: nil) },
                projectId: surface == "code" ? nil : (chat.project ?? ChatProject.sharedChatId),
                projectIcon: project?.icon, projectColor: project?.color
            )
        }
    }

    static let threeProjects = SidebarScenario(
        projects: [
            Project(id: "garden", name: "Garden Planner", icon: "leaf", color: "sage", pinned: true, updatedAt: 1),
            Project(id: "report", name: "Quarterly Report", icon: "chart-bar", color: "indigo", updatedAt: 1),
            Project(id: "recipes", name: "Recipe Notebook", icon: "coffee", color: "terracotta", updatedAt: 1)
        ],
        chats: [
            Chat(id: "chat-open", title: "Plan the raised beds", project: "garden", ageMinutes: 4),
            Chat(id: "g2", title: "Which tomatoes for shade?", project: "garden", ageMinutes: 55),
            Chat(id: "g3", title: "Compost ratios", project: "garden", ageMinutes: 60 * 26, pinned: true),
            Chat(id: "g4", title: "Watering schedule for July", project: "garden", ageMinutes: 60 * 50),
            Chat(id: "r1", title: "Summarize the revenue table", project: "report", ageMinutes: 12),
            Chat(id: "r2", title: "Draft the executive summary", project: "report", ageMinutes: 90),
            Chat(id: "c1", title: "Sourdough starter troubleshooting", project: "recipes", ageMinutes: 300),
            Chat(id: "c2", title: "Weeknight pasta ideas", project: "recipes", ageMinutes: 60 * 30),
            Chat(id: "c3", title: "Convert cups to grams", project: "recipes", ageMinutes: 60 * 60),
            Chat(id: "s1", title: "Name ideas for a bakery", project: nil, ageMinutes: 8),
            Chat(id: "s2", title: "Explain compound interest", project: nil, ageMinutes: 60 * 27),
            Chat(id: "s3", title: "Packing list for a weekend hike", project: nil, ageMinutes: 60 * 72, pinned: true)
        ],
        running: ["r1", "r2"]
    )

    static let hierarchy: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.needsYou = ["c1"]
        scenario.running = []
        return scenario
    }()

    /// Two archived projects beside the three, and a weekly automation whose older run waits for the person.
    static let archivedAndFolded: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.projects += [
            Project(id: "trip", name: "Lisbon Trip", icon: "airplane-tilt", color: "teal", updatedAt: 1, archivedAt: 1_795_000_000),
            Project(id: "thesis", name: "Thesis Notes", icon: "graduation-cap", color: "plum", updatedAt: 1, archivedAt: 1_790_000_000)
        ]
        scenario.chats += [
            Chat(id: "w1", title: "Weekly digest", project: "garden", ageMinutes: 20, automation: "Weekly digest"),
            Chat(id: "w2", title: "Weekly digest", project: "garden", ageMinutes: 60 * 24 * 7, automation: "Weekly digest"),
            Chat(id: "w3", title: "Weekly digest", project: "garden", ageMinutes: 60 * 24 * 14, automation: "Weekly digest")
        ]
        scenario.needsYou = ["w3"]
        return scenario
    }()

    static let manyProjects: SidebarScenario = {
        let names: [(String, String, String, String)] = [
            ("garden", "Garden Planner", "leaf", "sage"), ("report", "Quarterly Report", "chart-bar", "indigo"),
            ("recipes", "Recipe Notebook", "coffee", "terracotta"), ("trip", "Lisbon Trip", "airplane-tilt", "teal"),
            ("thesis", "Thesis Notes", "graduation-cap", "plum"), ("budget", "Household Budget", "currency-dollar", "amber"),
            ("band", "Band Practice", "music-notes", "rose"), ("reno", "Kitchen Renovation", "house", "slate"),
            ("novel", "Novel Draft", "book-open", "indigo")
        ]
        let projects = names.enumerated().map { index, entry in
            SidebarScenario.Project(
                id: entry.0, name: entry.1, icon: entry.2, color: entry.3, pinned: index == 0, updatedAt: 1
            )
        }
        var chats = names.enumerated().map { index, entry in
            SidebarScenario.Chat(id: "\(entry.0)-1", title: "First chat in \(entry.1)", project: entry.0, ageMinutes: Double(index * 40 + 5))
        }
        chats.append(SidebarScenario.Chat(id: "chat-open", title: "Plan the raised beds", project: "garden", ageMinutes: 2))
        chats.append(SidebarScenario.Chat(id: "s1", title: "Name ideas for a bakery", project: nil, ageMinutes: 8))
        var scenario = SidebarScenario(projects: projects, chats: chats)
        scenario.needsYou = ["recipes-1"]
        scenario.running = ["trip-1", "thesis-1"]
        scenario.unseen = ["report-1"]
        return scenario
    }()

    static let noProjectsSomeChats = SidebarScenario(
        projects: [],
        chats: [
            Chat(id: "chat-open", title: "Name ideas for a bakery", project: nil, ageMinutes: 8),
            Chat(id: "s2", title: "Explain compound interest", project: nil, ageMinutes: 60 * 3),
            Chat(id: "s3", title: "Packing list for a weekend hike", project: nil, ageMinutes: 60 * 8, pinned: true),
            Chat(id: "s4", title: "Rewrite my cover letter", project: nil, ageMinutes: 60 * 27),
            Chat(id: "s5", title: "Why is my sourdough flat?", project: nil, ageMinutes: 60 * 50),
            Chat(id: "s6", title: "Plan a three-day trip to Lisbon", project: nil, ageMinutes: 60 * 24 * 5),
            Chat(id: "s7", title: "Translate the museum leaflet", project: nil, ageMinutes: 60 * 24 * 12),
            Chat(id: "s8", title: "Budget for a bike repair", project: nil, ageMinutes: 60 * 24 * 40),
            Chat(id: "s9", title: "Birthday poem for Maren", project: nil, ageMinutes: 60 * 24 * 90)
        ]
    )

    static let nothingYet = SidebarScenario(projects: [], chats: [])

    static let projectsWithoutLooseChats: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.chats.removeAll { $0.project == nil }
        return scenario
    }()

    static let expandedEmptyProject: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.projects.append(Project(id: "fresh", name: "Fresh Idea", icon: "lightbulb", color: "amber", updatedAt: 1))
        scenario.expanded = ["fresh"]
        return scenario
    }()

    static let designTab: SidebarScenario = {
        var scenario = SidebarScenario(
            projects: [
                Project(id: "d1", name: "Bakery landing page", icon: "cake", color: "terracotta", updatedAt: 5, outputType: "website", designFolder: "bakery"),
                Project(id: "d2", name: "Opening-day poster", icon: "cake", color: "terracotta", updatedAt: 4, outputType: "poster", designFolder: "bakery"),
                Project(id: "d3", name: "Menu card", icon: "cake", color: "terracotta", updatedAt: 3, outputType: "document", designFolder: "bakery"),
                Project(id: "d4", name: "Zine cover", icon: "airplane-tilt", color: "teal", updatedAt: 2, outputType: "poster", designFolder: "zine"),
                Project(id: "d5", name: "Zine spread", icon: "airplane-tilt", color: "teal", updatedAt: 2, outputType: "poster", designFolder: "zine"),
                Project(id: "d6", name: "Birthday invitation", icon: "gift", color: "rose", pinned: true, updatedAt: 6, outputType: "poster"),
                Project(id: "d7", name: "Logo exploration", icon: "palette", color: "indigo", updatedAt: 1, outputType: "website")
            ],
            chats: [
                Chat(id: "chat-open", title: "Make the hero bolder", project: "d1", ageMinutes: 6),
                Chat(id: "k2", title: "Try a warmer palette", project: "d1", ageMinutes: 60 * 5)
            ]
        )
        scenario.designTab = true
        scenario.openChat = "chat-open"
        scenario.openDesign = "d1"
        scenario.designFolders = [
            DesignFolderSpec(id: "bakery", name: "Corner Bakery", icon: "cake", color: "terracotta", pinned: true),
            DesignFolderSpec(id: "empty", name: "Fresh Folder", icon: "lightbulb", color: "amber"),
            DesignFolderSpec(id: "zine", name: "Travel Zine", icon: "airplane-tilt", color: "teal")
        ]
        scenario.expandedDesignFolders = ["bakery", "empty"]
        return scenario
    }()

    static let codeEmpty: SidebarScenario = {
        var scenario = SidebarScenario(projects: [], chats: [])
        scenario.surface = "code"
        return scenario
    }()

    static let codeTab: SidebarScenario = {
        var scenario = SidebarScenario(
            projects: [],
            chats: [
                Chat(id: "chat-open", title: "Fix the flaky date test", project: nil, ageMinutes: 6),
                Chat(id: "k2", title: "Rename the settings module", project: nil, ageMinutes: 60 * 3),
                Chat(id: "k3", title: "Why does CI cache miss?", project: nil, ageMinutes: 60 * 28),
                Chat(id: "k4", title: "Split the long reducer", project: nil, ageMinutes: 60 * 60)
            ]
        )
        scenario.surface = "code"
        return scenario
    }()
}

/// The app's environment around a real `ContentView`, with invented data and no live runtime.
@MainActor
final class SidebarWorld {
    static let size = CGSize(width: 1100, height: 760)
    static let sidebarWidth: CGFloat = 280

    let api = MokunAPIService.shared
    let appState: MokunAppState
    let window: NSWindow
    let host: NSHostingView<AnyView>
    let appSupportRoot: URL

    /// `prepare` runs once the window's state exists (open a page, a dialog); `libraryProvider` lists the files
    /// the Library and a project's Files tab show.
    init(
        scheme: ColorScheme,
        scenario: SidebarScenario,
        size: CGSize = SidebarWorld.size,
        libraryProvider: (any ProjectArtifactsProviding)? = nil,
        showsInspector: Bool = false,
        breathHold: MokunPulseDot.Breath? = nil,
        runtimeManager: RuntimeManager = RuntimeManager(),
        recentProjects: RecentProjectsStore = RecentProjectsStore(),
        chatFiles: ChatFilesStore = ChatFilesStore(),
        editorStore: WorkspaceEditorStore = WorkspaceEditorStore(),
        pinnedDefaults: [String: Any] = [:],
        prepare: (MokunAppState) -> Void = { _ in }
    ) throws {
        // Read when the app state is made, so pinned first: the argument domain never touches the user's own preferences.
        var pinned: [String: Any] = [
            "designTab": scenario.designTab, "surfaceMode": scenario.surface, "inspectorMode": showsInspector ? "shown" : "hidden",
            "sidebarMode": "auto", "shellSidebarWidth": 272.0, "bottomTerminalVisible": false
        ]
        if scenario.designTab {
            pinned[MokunDefaultsKey.designFolderExpanded] = scenario.expandedDesignFolders
            if let open = scenario.openDesign { pinned[MokunDefaultsKey.designOpenProject] = open }
        }
        pinned.merge(pinnedDefaults) { _, new in new }
        if showsInspector { pinned["rightInspectorSelectedTab"] = InspectorTab.overview.rawValue }
        UserDefaults.standard.setVolatileDomain(pinned, forName: UserDefaults.argumentDomain)
        appState = MokunAppState()
        appSupportRoot = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-sidebar-snapshot-\(UUID().uuidString)", isDirectory: true)
        try Self.writeProjectIndex(scenario, under: appSupportRoot)
        let settings = Data(#"{"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true}"#.utf8)
        api.cachedSettings = try JSONDecoder().decode(AppSettings.self, from: settings)
        for project in scenario.chatProjects { api.cachedProjectSettings[project.rootPath] = api.cachedSettings }
        api.currentState = try Self.state(scenario)
        let scope: String? = MokunAPIService.allProjectsSessionsScope
        api.cachedSessions = scenario.sessions
        api.cachedSessionsWorkspaceRoot = scope
        api.cachedSessionsListUpdateCount = api.sessionListUpdateCount
        api.isConnected = true
        appState.selectedSessionId = scenario.openChat
        if !scenario.expanded.isEmpty { UserDefaults.standard.set(scenario.expanded, forKey: MokunDefaultsKey.chatProjectExpanded) }
        prepare(appState)

        let store = ChatProjectStore(appSupportRoot: appSupportRoot, defaults: InMemoryDefaults())
        let root = ContentView()
            .environment(appState)
            .environment(api)
            .environment(runtimeManager)
            .environment(recentProjects)
            .environment(AgentsBackgroundModel())
            .environment(LoginItemModel())
            .environment(OverviewDisclosureStore())
            .environment(store)
            .environment(editorStore)
            .environment(WorkspaceExplorerStore())
            .environment(ChatCanvasStore())
            .environment(DesignViewerFocus())
            .environment(BrowserPaneStore())
            .environment(ComposerReferenceInbox())
            .environment(GitStripStore())
            .environment(ChangesReviewStore())
            .environment(chatFiles)
            .environment(ProjectTrustViewModel())
            .environment(\.chatFontSize, ChatTextSize.defaultPoints)
            .environment(\.projectArtifactsProvider, libraryProvider)
            .environment(\.mokunBreathHold, breathHold)
            .environment(\.colorScheme, scheme)
            .frame(width: size.width, height: size.height)
            .shellWindowBackground()
        host = NSHostingView(rootView: AnyView(root))
        host.frame = NSRect(origin: .zero, size: size)
        host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        window = NSWindow(contentRect: host.frame, styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
        window.appearance = host.appearance
        window.contentView = host
        window.orderFrontRegardless()
    }

    func close() {
        window.orderOut(nil)
        window.contentView = nil
        api.currentState = nil
        api.cachedSessions = nil
        api.cachedSessionsWorkspaceRoot = nil
        UserDefaults.standard.removeVolatileDomain(forName: UserDefaults.argumentDomain)
        // The tree unfolds the open chat's project and keeps that in the app's preferences: leave none behind.
        UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.chatProjectExpanded)
        try? FileManager.default.removeItem(at: appSupportRoot)
    }

    /// Waits for the list load and layout, then writes the sidebar column as a PNG.
    func write(to dir: URL, name: String, scheme: ColorScheme) async throws {
        try await Task.sleep(for: .milliseconds(1500))
        host.layoutSubtreeIfNeeded()
        host.displayIfNeeded()
        let rect = NSRect(x: 0, y: 0, width: Self.sidebarWidth, height: Self.size.height)
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: rect))
        host.cacheDisplay(in: rect, to: rep)
        let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
        try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
    }

    /// Waits for the loads and layout, then writes the whole window as a PNG.
    func writeWindow(to dir: URL, name: String, scheme: ColorScheme, settle: Duration = .milliseconds(2500)) async throws {
        try await Task.sleep(for: settle)
        // The window has no runtime: the toast of a list that could not load is not what a render shows.
        appState.dismissToast()
        try await Task.sleep(for: .milliseconds(400))
        host.layoutSubtreeIfNeeded()
        host.displayIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
        try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
    }

    // MARK: Data

    private static func state(_ scenario: SidebarScenario) throws -> AgentState {
        var state = try JSONSerialization.jsonObject(with: PreviewFixtures.data(named: "state")) as? [String: Any] ?? [:]
        state["sessionId"] = scenario.openChat
        state["workspaceRoot"] = scenario.surface == "code"
            ? scenario.codeRootPath
            : scenario.root(of: scenario.chats.first { $0.id == scenario.openChat }?.project)
        state["messages"] = scenario.openMessages.enumerated().map { index, message in
            ["id": "m\(index)", "order": index, "role": message.role, "text": message.text, "createdAt": 1_800_000_000_000 + index]
        }
        var activity: [String: Any] = [:]
        for id in scenario.running { activity[id] = ["status": "running", "generating": true, "phase": "generating"] }
        for id in scenario.needsYou { activity[id] = ["status": "waiting_input", "pendingUserInput": true, "phase": "waiting"] }
        state["sessionActivity"] = activity
        state["unseenCompletions"] = Array(scenario.unseen)
        return try JSONDecoder().decode(AgentState.self, from: JSONSerialization.data(withJSONObject: state))
    }

    private static func writeProjectIndex(_ scenario: SidebarScenario, under root: URL) throws {
        let records: [[String: Any]] = scenario.chatProjects.map { project in
            var record: [String: Any] = [
                "id": project.id, "name": project.name, "summary": project.summary, "rootPath": project.rootPath,
                "createdAt": 1, "updatedAt": project.updatedAt
            ]
            if let icon = project.icon { record["icon"] = icon }
            if let color = project.color { record["color"] = color }
            if project.isPinned { record["pinned"] = true }
            if let instructions = project.instructions { record["instructions"] = instructions }
            record["documents"] = project.documents.map {
                ["id": $0.id, "name": $0.name, "originalPath": "", "storedPath": $0.storedPath, "sizeBytes": $0.sizeBytes, "createdAt": 1]
            }
            record["readOnlyPaths"] = project.readOnlyPaths.map(\.wireValue)
            if let archivedAt = project.archivedAt { record["archivedAt"] = archivedAt }
            if let design = project.design {
                var fact: [String: Any] = ["outputType": design.outputType]
                if let folderId = design.folderId { fact["folderId"] = folderId }
                record["design"] = fact
            }
            if let folder = project.workingFolder {
                record["workingFolder"] = ["path": folder.path, "label": folder.label, "createdAt": folder.createdAt]
            }
            return record
        }
        let folders: [[String: Any]] = scenario.designFolders.map {
            var folder: [String: Any] = [
                "id": $0.id, "name": $0.name, "icon": $0.icon, "color": $0.color,
                "createdAt": 1, "updatedAt": 1, "readOnlyPathCount": 0, "documentCount": 0
            ]
            if $0.pinned { folder["pinned"] = true }
            return folder
        }
        let json = try JSONSerialization.data(withJSONObject: ["schemaVersion": 4, "projects": records, "designFolders": folders])
        let url = root.appendingPathComponent("Chat Projects/index.json")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try json.write(to: url)
    }
}
