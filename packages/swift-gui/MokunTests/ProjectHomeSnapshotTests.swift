import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of a chat project's home on its tabs and on each section of Knowledge and Settings, the shared space's options and the Settings
/// window in Chat and Code, light + dark, from the real `ContentView` in an offscreen window. Skipped unless
/// the runner gets `MOKUN_VISUAL_SNAPSHOT_DIR` (`TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR=<dir>`). Every name, path,
/// chat and file is invented; there is no runtime behind the window, so lists the runtime answers (memories,
/// indexed folders), servers and skills come from invented caches the tests seed.
@MainActor
final class ProjectHomeSnapshotTests: XCTestCase {
    private static let windowSize = CGSize(width: 1280, height: 800)

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func render(
        _ name: String,
        scenario: SidebarScenario = .gardenHome,
        size: CGSize = ProjectHomeSnapshotTests.windowSize,
        settle: Duration = .milliseconds(2500),
        prepare: @escaping (MokunAppState) -> Void
    ) async throws {
        let dir = try outputDirectory()
        let provider = FilesRenderStub(projectId: "garden")
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: scenario, size: size, libraryProvider: provider, prepare: prepare
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: settle)
            world.close()
        }
    }

    func testRenderChatsTab() async throws {
        try await render("home-1-chats") { $0.presentProjectHome("garden", tab: .chats) }
    }

    // MARK: Polish renders

    private func polish(_ name: String, scenario: SidebarScenario = .gardenHome, entries: Bool = true, prepare: @escaping (MokunAppState) -> Void) async throws {
        let dir = try outputDirectory()
        let provider = FilesRenderStub(projectId: "garden")
        provider.hidesEntries = !entries
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: scenario, size: Self.windowSize, libraryProvider: provider, showsInspector: true, prepare: prepare
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: .milliseconds(2500))
            world.close()
        }
    }

    /// A project with chats in several date groups, an automation's runs and files, with an inspector the page hides.
    private static let polishScenario: SidebarScenario = {
        var scenario = SidebarScenario.gardenHome
        scenario.chats += [
            .init(id: "w1", title: "Weekly digest", project: "garden", ageMinutes: 60 * 24 * 3, automation: "Weekly digest"),
            .init(id: "w2", title: "Weekly digest", project: "garden", ageMinutes: 60 * 24 * 10, automation: "Weekly digest"),
            .init(id: "g5", title: "Frost dates for the allotment", project: "garden", ageMinutes: 60 * 24 * 40)
        ]
        scenario.projects[0].workingFolder = "/Users/alice/Allotment/notes"
        return scenario
    }()

    func testRenderPolishChats() async throws {
        try await polish("polish-1-chats", scenario: Self.polishScenario) { $0.presentProjectHome("garden", tab: .chats) }
    }

    /// No purpose, no instructions, no files, no folder: the quiet empty states.
    func testRenderPolishChatsBare() async throws {
        var scenario = SidebarScenario.threeProjects
        scenario.projects[0].summary = ""
        try await polish("polish-2-chats-bare", scenario: scenario, entries: false) { $0.presentProjectHome("garden", tab: .chats) }
    }

    func testRenderPolishFiles() async throws {
        try await polish("polish-3-files", scenario: Self.polishScenario) { $0.presentProjectHome("garden", tab: .files) }
    }

    func testRenderPolishFilesEmpty() async throws {
        try await polish("polish-4-files-empty", scenario: Self.polishScenario, entries: false) { $0.presentProjectHome("garden", tab: .files) }
    }

    func testRenderPolishFilesGrouped() async throws {
        UserDefaults.standard.set(true, forKey: MokunDefaultsKey.projectFilesGroupByChat)
        defer { UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.projectFilesGroupByChat) }
        try await polish("polish-5-files-grouped", scenario: Self.polishScenario) { $0.presentProjectHome("garden", tab: .files) }
    }

    /// The sidebar of a window whose listing holds chats of a project that no longer exists: no row for it.
    func testRenderPolishSidebarWithoutGhostProjects() async throws {
        var scenario = SidebarScenario.threeProjects
        scenario.chats += [
            .init(id: "x1", title: "Left behind in a deleted project", project: "ghost-2be25e", ageMinutes: 30),
            .init(id: "x2", title: "Another one", project: "ghost-77aa10", ageMinutes: 90)
        ]
        try await polish("polish-7-sidebar-ghosts", scenario: scenario) { $0.showChat() }
    }

    func testRenderFilesTab() async throws {
        try await render("home-2-files") { $0.presentProjectHome("garden", tab: .files) }
    }

    private static var gardenRoot: String { SidebarScenario.gardenHome.chatProjects[0].rootPath }

    /// One section of the Knowledge or Settings tab, with the project's lists seeded.
    private func renderSection(
        _ name: String,
        _ section: ProjectHomeSection,
        size: CGSize = ProjectHomeSnapshotTests.windowSize
    ) async throws {
        try await render(name, size: size) {
            Self.seedLists(root: Self.gardenRoot)
            Self.seedProjectSettings(root: Self.gardenRoot)
            $0.presentProjectHome("garden", section: section)
        }
    }

    func testRenderKnowledgeInstructions() async throws {
        try await renderSection("home-3-knowledge-instructions", .instructions)
    }

    func testRenderKnowledgeSources() async throws {
        try await renderSection("home-3-knowledge-sources", .sources)
    }

    func testRenderKnowledgeMemories() async throws {
        try await renderSection("home-3-knowledge-memories", .memories)
    }

    func testRenderSettingsGeneral() async throws {
        try await renderSection("home-4-settings-general", .general)
    }

    func testRenderSettingsMcp() async throws {
        try await renderSection("home-4-settings-mcp", .mcp)
    }

    func testRenderSettingsSkills() async throws {
        try await renderSection("home-4-settings-skills", .skills)
    }

    func testRenderSettingsMemorySearch() async throws {
        try await renderSection("home-4-settings-memory-search", .memorySearch)
    }

    func testRenderSettingsDesign() async throws {
        try await renderSection("home-4-settings-design", .design)
    }

    func testRenderSettingsDangerZone() async throws {
        try await renderSection("home-4-settings-danger", .danger)
    }

    /// A window too narrow for the list beside the section: the section list is the Settings window's menu.
    func testRenderSettingsNarrow() async throws {
        try await renderSection("home-4-settings-narrow", .general, size: CGSize(width: 900, height: 800))
    }

    /// What the Look button opens: the colour swatches and the icon grid.
    func testRenderLookPopover() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let popover = ProjectLookPopover(
                selectedIcon: "leaf", selectedColor: "sage", onSelectIcon: { _ in }, onSelectColor: { _ in }
            )
            .background(MokunTheme.panelBackground)
            let host = NSHostingView(rootView: AnyView(popover.environment(\.colorScheme, scheme)))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: ProjectLookPopover.size)
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(500))
            host.layoutSubtreeIfNeeded()
            host.display()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("home-4-settings-look-popover-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    /// The Sources status line and the Memory & search index list with a seeded status: the full-window renders
    /// have no runtime to answer for them.
    func testRenderIndexStatusViews() async throws {
        let dir = try outputDirectory()
        let status = try JSONDecoder().decode(MokunAPIService.ProjectKnowledgeStatus.self, from: Data("""
        {"available":true,"enabled":true,"fileCount":212,"chunkCount":3480,"lastIndexedAt":null,"lastError":null,
         "sources":[{"path":"/Users/alice/Documents/Allotment","label":"Allotment","kind":"read-only","fileCount":205,
                     "chunkCount":3400,"lastIndexedAt":null,"errorCount":0,"errors":[]},
                    {"path":"/Users/alice/Garden/Seed catalog 2027.pdf","label":"Seed catalog 2027","kind":"document",
                     "fileCount":7,"chunkCount":80,"lastIndexedAt":null,"errorCount":0,"errors":[]}],
         "other":null,"storageBytes":48000000,"embeddedChunkCount":3200,"embeddableChunkCount":3480,"embeddingsEnabled":true}
        """.utf8))
        let model = KnowledgeIndexViewModel()
        model.status = status
        for scheme in [ColorScheme.light, .dark] {
            let page = VStack(alignment: .leading, spacing: 24) {
                ProjectIndexStatusRow(line: KnowledgeIndexPresentation.statusLine(status, progress: nil), onOpenSettings: {})
                KnowledgeIndexView(viewModel: model, embedded: true)
            }
            .padding(32)
            .toggleStyle(.mokunRow)
            try await writeView(page, size: CGSize(width: 720, height: 760), scheme: scheme, to: dir, name: "home-index-status")
        }
    }

    private func writeView(_ view: some View, size: CGSize, scheme: ColorScheme, to dir: URL, name: String) async throws {
        let page = view
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            .background(MokunTheme.windowBackground)
            .environment(MokunAPIService.shared)
            .environment(MokunAppState())
            .environment(\.colorScheme, scheme)
        let host = NSHostingView(rootView: AnyView(page))
        host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        host.frame = NSRect(origin: .zero, size: size)
        let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = host.appearance
        window.contentView = host
        try await Task.sleep(for: .milliseconds(600))
        host.layoutSubtreeIfNeeded()
        host.display()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
        try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
        window.orderOut(nil)
    }

    /// Memory rows closed, opened and opened with the outside mark, in two columns and stacked.
    func testRenderMemoryRows() async throws {
        let dir = try outputDirectory()
        let text = "The raised beds get compost in March and again after the first harvest. "
        let record = { (id: String, category: String, topic: String, confidence: Double, outside: Bool) in
            MokunAPIService.MemoryRecord(
                id: id, workspaceHash: "w", category: category, topic: topic, content: String(repeating: text, count: 4),
                confidence: confidence, source: "chat", createdAt: Date().addingTimeInterval(-8 * 3600).timeIntervalSince1970 * 1000,
                lastValidatedAt: 0, tags: ["garden", "compost"], fromOutsideContent: outside
            )
        }
        let rows = [
            record("closed", "decision", "Compost twice a year", 0.95, false),
            record("open", "project-structure", "Where the bed plans are kept", 0.7, false),
            record("outside", "fact", "When to compost", 0.95, true)
        ]
        for (name, width) in [("wide", CGFloat(820)), ("narrow", 420)] {
            for scheme in [ColorScheme.light, .dark] {
                let card = VStack(spacing: 0) {
                    ForEach(rows) { row in
                        MemoryRowView(
                            memory: row, isOpen: row.id != "closed", isStacked: name == "narrow", isDeleting: false,
                            onToggle: {}, onEdit: {}, onDelete: {}
                        )
                        .settingsCardSlice(isFirst: row.id == rows.first?.id, isLast: row.id == rows.last?.id)
                    }
                }
                try await writeView(card.padding(32), size: CGSize(width: width, height: 620), scheme: scheme, to: dir, name: "memory-rows-\(name)")
            }
        }
    }

    func testRenderMemoryInfoPopover() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let popover = MemoryInfoPopover(
                observability: nil, isLoading: false, isEmpty: false, onExport: {}, onRefresh: {}, onClear: {}
            )
            try await writeView(popover, size: CGSize(width: 320, height: 380), scheme: scheme, to: dir, name: "memory-info")
        }
    }

    /// Memory off for the project, so the Settings sections show their dependent rows and the
    /// Memories section its note.
    private static func seedProjectSettings(root: String) {
        let api = MokunAPIService.shared
        api.cachedProjectSettings[root]?.projectKnowledgeEnabled = true
        api.cachedProjectSettings[root]?.autoMemoryEnabled = false
    }

    /// Invented memories, servers and skills in the caches the panes read for `root`.
    private static func seedLists(root: String) {
        let api = MokunAPIService.shared
        let categories = ["preference", "preference", "decision", "fact", "fact", "fact", "convention", "decision", "fact"]
        let topics = [
            "Metric units", "Short sentences", "Raised beds only", "Allotment is 8 by 12 m", "Last frost mid May",
            "Clay soil below 30 cm", "Latin name in brackets", "No peat compost", "Water butt holds 200 l"
        ]
        // Two today, one yesterday, two within the week, the rest older.
        let agesInDays = [0, 0, 1, 3, 5, 20, 30, 40, 60]
        let records = zip(categories, topics).enumerated().map { index, pair in
            MokunAPIService.MemoryRecord(
                id: "m\(index)", workspaceHash: "w", category: pair.0, topic: pair.1,
                content: "Invented note \(index + 1) for this render, long enough to wrap onto a second line in the list.",
                confidence: index == 4 ? 0.7 : 0.9, source: "chat",
                createdAt: Date().addingTimeInterval(Double(-agesInDays[index] * 86_400 - index)).timeIntervalSince1970 * 1000,
                lastValidatedAt: 0, tags: index == 6 ? ["compacted"] : []
            )
        }
        api.cachedMemories = records
        api.cachedMemoryStats = MokunAPIService.MemoryStats(
            total: records.count, byCategory: Dictionary(grouping: records, by: \.category).mapValues(\.count), observability: nil
        )
        api.cachedMemoryWorkspaceRoot = root
        api.cachedMemoryQuery = MokunAPIService.MemoryListQuery()
        let servers = ["browser", "calendar", "files", "notes", "weather", "tasks", "mail"].enumerated().map { index, name in
            var server = McpServerInfo(
                name: name, transport: "stdio", enabled: index % 3 != 0, command: "npx", args: [name], url: nil,
                env: nil, headers: nil, timeoutMs: nil, scope: index < 3 ? "global" : "project", bundled: nil, surfaces: nil
            )
            // One app server this project switched off for itself, beside one the app switched off.
            server.projectEnabled = index != 1
            return server
        }
        api.cachedMcpServersByRoot[root] = servers
        api.cachedSkills = ["Plan a planting calendar", "Summarize a seed catalog", "Draft a watering schedule", "Convert units",
                            "Write a shopping list", "Check frost dates", "Compost calculator"].enumerated().map { index, name in
            var skill = SkillState(
                id: "skill-\(index)", name: name, description: "Invented skill that \(name.lowercased()) for this render.",
                slashCommand: nil, source: index < 3 ? "global" : "project", mode: nil, priority: nil
            )
            skill.scope = index < 3 ? "global" : "project"
            skill.projectEnabled = index != 2
            return skill
        }
        api.cachedSkillsRoot = root == SidebarScenario.sharedRoot ? nil : root
    }

    /// The Settings window in the Chat tab: no "This project" group.
    func testRenderSettingsWindowInChat() async throws {
        try await render("settings-window-chat") { $0.presentSettings(.appearance) }
    }

    /// The Settings window in the Code tab: no "This project" group any more.
    func testRenderSettingsWindowInCode() async throws {
        try await render("settings-window-code", scenario: .codeTab) { $0.presentSettings(.appearance) }
    }
}

extension SidebarScenario {
    /// A garden project with a purpose, instructions, documents and chats, beside two others.
    static let gardenHome: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.projects[0].summary = "Plan the beds, order seeds and keep a planting calendar for the allotment."
        scenario.projects[0].instructions = """
        Answer in short sentences and metric units.
        Name plants by their common name first, the Latin name in brackets.
        Ask before suggesting anything that needs a trip to the shop.
        """
        scenario.projects[0].documents = ["Seed catalog 2027.pdf", "Bed layout.xlsx"]
        scenario.projects[0].readOnlyPaths = ["/Users/alice/Documents/Allotment"]
        scenario.running = ["g2"]
        return scenario
    }()
}
