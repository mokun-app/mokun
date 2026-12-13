import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// The answer a chat's working-folder status gets in the renders: whose folder it is.
@MainActor
private final class OriginStub: WorkingFolderStatusReading {
    let origin: WorkingFolderStatus.Origin
    init(_ origin: WorkingFolderStatus.Origin) { self.origin = origin }

    func workingFolderStatus() async throws -> WorkingFolderStatus {
        WorkingFolderStatus(root: "/Users/alice/Allotment/notes", origin: origin, access: .write)
    }
}

/// Opt-in renders of a project's working folder, the composer's project chip, the files list's origins, grouping
/// and drop target, and the sidebar's folded automation runs, light + dark. Skipped unless the runner gets
/// `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`. Every name, path, chat and file is invented.
@MainActor
final class ProjectContextSnapshotTests: XCTestCase {
    private static let windowSize = CGSize(width: 1280, height: 800)
    private static let folder = "/Users/alice/Allotment/notes"

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func window(
        _ name: String,
        scenario: SidebarScenario = .gardenHome,
        settle: Duration = .milliseconds(2500),
        prepare: @escaping (MokunAppState) -> Void
    ) async throws {
        let dir = try outputDirectory()
        let provider = FilesRenderStub(projectId: "garden")
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: scenario, size: Self.windowSize, libraryProvider: provider, prepare: prepare
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: settle)
            world.close()
        }
    }

    /// A view on the panel background, at its own size, as a PNG per scheme.
    private func card<Content: View>(_ name: String, width: CGFloat? = nil, @ViewBuilder _ content: () -> Content) async throws {
        let dir = try outputDirectory()
        let body = content()
        for scheme in [ColorScheme.light, .dark] {
            let framed = body
                .environment(MokunAPIService.shared)
                .environment(MokunAppState())
                .environment(\.colorScheme, scheme)
                .padding(16)
                .frame(width: width)
                .background(MokunTheme.panelBackground)
            let host = NSHostingView(rootView: AnyView(framed))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: host.fittingSize)
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(700))
            host.frame = NSRect(origin: .zero, size: host.fittingSize)
            host.layoutSubtreeIfNeeded()
            host.display()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    private func gardenWithFolder(_ path: String? = ProjectContextSnapshotTests.folder) -> SidebarScenario {
        var scenario = SidebarScenario.gardenHome
        scenario.projects[0].workingFolder = path
        return scenario
    }

    // MARK: Project working folder

    func testRenderSettingsGeneralWithFolder() async throws {
        try await window("stage5-1-settings-general-folder", scenario: gardenWithFolder()) {
            $0.presentProjectHome("garden", section: .general)
        }
    }

    func testRenderSettingsGeneralWithoutFolder() async throws {
        try await window("stage5-1-settings-general-no-folder", scenario: gardenWithFolder(nil)) {
            $0.presentProjectHome("garden", section: .general)
        }
    }

    func testRenderOverviewRow() async throws {
        try await window("stage5-1-home-overview-folder", scenario: gardenWithFolder()) {
            $0.presentProjectHome("garden", tab: .chats)
        }
    }

    private func chipStore() throws -> (ChatProjectStore, URL) {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-chip-render-\(UUID().uuidString)", isDirectory: true)
        let record: [String: Any] = [
            "id": "garden", "name": "Garden Planner", "summary": "", "rootPath": root.appendingPathComponent("garden").path, "createdAt": 1, "updatedAt": 1,
            "icon": "leaf", "color": "sage", "documents": [], "readOnlyPaths": [],
            "workingFolder": ["path": Self.folder, "label": "notes", "createdAt": 1]
        ]
        let json = try JSONSerialization.data(withJSONObject: ["schemaVersion": 4, "projects": [record]])
        let url = root.appendingPathComponent("Chat Projects/index.json")
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try json.write(to: url)
        let store = ChatProjectStore(appSupportRoot: root, defaults: InMemoryDefaults())
        try store.setActiveProject(try XCTUnwrap(store.project(with: "garden")))
        return (store, root)
    }

    /// The chip of a project's folder, and of a chat's own folder beside it.
    func testRenderFolderChips() async throws {
        let (store, root) = try chipStore()
        defer { try? FileManager.default.removeItem(at: root) }
        let project = OriginStub(.project)
        let own = OriginStub(.chat)
        try await card("stage5-2-folder-chip-project") {
            VStack(alignment: .leading, spacing: 12) {
                ComposerFolderChip(folder: Self.folder, showsLabel: true, maxNameWidth: 160, onShow: {}, onChange: {}, statusReader: project)
                ComposerFolderChip(folder: "/Users/alice/Desktop/receipts", showsLabel: true, maxNameWidth: 160, onShow: {}, onChange: {}, statusReader: own)
            }
            .environment(store)
        }
    }

    /// The menus of the two origins.
    func testRenderFolderChipMenus() async throws {
        try await card("stage5-2-folder-chip-menu-project", width: 372) {
            ComposerFolderMenuPanel(
                folder: Self.folder, indexLabel: nil,
                items: ComposerFolderMenu.items(origin: .project, hasProject: true, projectHasFolder: true), onSelect: { _ in }
            )
        }
        try await card("stage5-2-folder-chip-menu-own", width: 372) {
            ComposerFolderMenuPanel(
                folder: "/Users/alice/Desktop/receipts", indexLabel: nil,
                items: ComposerFolderMenu.items(origin: .chat, hasProject: true, projectHasFolder: true), onSelect: { _ in }
            )
        }
    }

    // MARK: Composer project chip

    /// The chat of a project: its chip leads the strip (the strip also shows the project's folder).
    func testRenderComposerWithProjectChip() async throws {
        try await window("stage5-3-composer-project-chip", scenario: gardenWithFolder()) { _ in }
    }

    func testRenderProjectPopover() async throws {
        let scenario = gardenWithFolder()
        var project = scenario.chatProjects[0]
        project.designSystem = "linear"
        let settings = try JSONDecoder().decode(AppSettings.self, from: Data("""
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,
         "maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"defaultModel":"local",
         "docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off",
         "toonDelimiter":",","sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true,"autoMemoryEnabled":true}
        """.utf8))
        let rows = ComposerProjectContext.rows(project: project, settings: settings, memoryCount: 9, designSystemTitle: "Linear")
        try await card("stage5-3-project-popover", width: 332) {
            ComposerProjectPopover(projectName: project.name, rows: rows, onOpen: { _ in }, onMove: {})
        }
    }

    // MARK: Files

    func testRenderFilesListOrigins() async throws {
        try await window("stage5-4-files-origins") { $0.presentProjectHome("garden", tab: .files) }
    }

    func testRenderFilesGroupedByChat() async throws {
        UserDefaults.standard.set(true, forKey: MokunDefaultsKey.projectFilesGroupByChat)
        defer { UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.projectFilesGroupByChat) }
        try await window("stage5-4-files-grouped") { $0.presentProjectHome("garden", tab: .files) }
    }

    /// The list while Finder files are dragged over it.
    func testRenderFilesDropTarget() async throws {
        let entries = FilesRenderStub.all.filter { $0.projectId == "garden" }
        let titles = LibraryCatalog.chatTitles(in: entries)
        try await card("stage5-4-files-drop-target", width: 1000) {
            ZStack {
                LibraryFileList(entries: entries) { entry in
                    LibraryFileRow(
                        entry: entry, detail: LibraryCatalog.detailLine(of: entry, titles: titles, projectName: nil), target: .project,
                        keepAction: nil, canvasAction: nil, chatAction: nil, open: {}
                    )
                }
                LibraryDropHighlight()
            }
        }
    }

    // MARK: Sidebar

    private static let automationScenario: SidebarScenario = {
        var scenario = SidebarScenario.threeProjects
        scenario.chats = [
            .init(id: "chat-open", title: "Plan the raised beds", project: "garden", ageMinutes: 4),
            .init(id: "g2", title: "Which tomatoes for shade?", project: "garden", ageMinutes: 55),
            .init(id: "d1", title: "Weekly digest · Monday", project: "garden", ageMinutes: 20, automation: "Weekly digest"),
            .init(id: "d2", title: "Weekly digest · last Monday", project: "garden", ageMinutes: 60 * 24 * 7, automation: "Weekly digest"),
            .init(id: "d3", title: "Weekly digest · two weeks ago", project: "garden", ageMinutes: 60 * 24 * 14, automation: "Weekly digest"),
            .init(id: "i1", title: "Inbox sweep", project: "garden", ageMinutes: 60 * 3, automation: "Inbox sweep"),
            .init(id: "g3", title: "Compost ratios", project: "garden", ageMinutes: 60 * 26, pinned: true),
            .init(id: "r1", title: "Summarize the revenue table", project: "report", ageMinutes: 12),
            .init(id: "s1", title: "Name ideas for a bakery", project: nil, ageMinutes: 8)
        ]
        scenario.unseen = ["d1"]
        return scenario
    }()

    func testRenderSidebarFoldedAutomation() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(scheme: scheme, scenario: Self.automationScenario)
            try await world.write(to: dir, name: "stage5-5-sidebar-fold-collapsed", scheme: scheme)
            world.close()
        }
    }

    /// The open chat is a run of the automation: its fold is open and lists every run, newest first.
    func testRenderSidebarUnfoldedAutomation() async throws {
        let dir = try outputDirectory()
        var scenario = Self.automationScenario
        scenario.openChat = "d2"
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(scheme: scheme, scenario: scenario)
            try await world.write(to: dir, name: "stage5-5-sidebar-fold-expanded", scheme: scheme)
            world.close()
        }
    }
}
