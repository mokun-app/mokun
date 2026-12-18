import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of the Code tab's shell — the workspace tree in the sidebar and a workspace's home — light +
/// dark, from the real `ContentView` in an offscreen window (switch: `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`).
/// Every name, path and chat is invented. The pooled runtimes are `sleep` processes: they make a workspace
/// "pooled" without a runtime behind it, and an unanswered busy probe reads as working.
@MainActor
final class CodeShellSnapshotTests: XCTestCase {
    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func pooledRuntimes(_ names: [String]) throws -> (RuntimeManager, [Process]) {
        let manager = RuntimeManager()
        var processes: [Process] = []
        for name in names {
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/sleep")
            process.arguments = ["600"]
            try process.run()
            processes.append(process)
            let url = URL(fileURLWithPath: "\(SidebarScenario.developerRoot)/\(name)")
            let key = RuntimeManager.poolKey(workspace: url, mode: .code)
            manager.pool[key] = RuntimeManager.PooledRuntime(
                key: key, workspace: url, mode: .code, process: process, port: 1, token: "t"
            )
        }
        return (manager, processes)
    }

    private func recents(_ names: [String]) -> RecentProjectsStore {
        let store = RecentProjectsStore(defaults: InMemoryDefaults())
        for name in names.reversed() { store.add(URL(fileURLWithPath: "\(SidebarScenario.developerRoot)/\(name)")) }
        return store
    }

    private func render(
        _ name: String,
        scenario: SidebarScenario = .fourWorkspaces,
        pooled: [String] = ["seedling", "kiln"],
        sidebarOnly: Bool = false,
        settle: Duration = .milliseconds(2500),
        prepare: @escaping (MokunAppState) -> Void = { _ in }
    ) async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let (manager, processes) = try pooledRuntimes(pooled)
            defer { processes.forEach { $0.terminate() } }
            UserDefaults.standard.set([scenario.codeRootPath], forKey: MokunDefaultsKey.codeProjectExpanded)
            let world = try SidebarWorld(
                scheme: scheme, scenario: scenario, size: CGSize(width: 1280, height: 800), runtimeManager: manager,
                recentProjects: recents(["seedling", "kiln", "harbor", "lantern"]), prepare: prepare
            )
            if sidebarOnly {
                try await world.write(to: dir, name: name, scheme: scheme)
            } else {
                try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: settle)
            }
            world.close()
            UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.codeProjectExpanded)
        }
    }

    func testRenderSidebar() async throws {
        try await render("code-1-sidebar", sidebarOnly: true)
    }

    /// A chat of a sleeping workspace: its transcript read-only, "Starting harbor…" where the composer is.
    func testRenderOpeningAnAsleepWorkspacesChat() async throws {
        var scenario = SidebarScenario.fourWorkspaces
        scenario.openChat = "h1"
        scenario.openMessages = [
            (role: "user", text: "Why does the tide table fail to parse on leap days?"),
            (role: "assistant", text: "The parser treats day 60 as March 1 in every year. Leap years need the extra day before that.")
        ]
        try await render("code-2-opening-asleep-chat", scenario: scenario) {
            $0.startingWorkspaceName = "harbor"
        }
    }

    private var seedlingRoot: String { "\(SidebarScenario.developerRoot)/seedling" }

    func testRenderHomeChats() async throws {
        try await render("code-3-home-chats") { $0.presentProjectHome(SidebarScenario.codeRoot, tab: .chats) }
    }

    func testRenderHomeChanges() async throws {
        try await render("code-3-home-changes") { $0.presentProjectHome(SidebarScenario.codeRoot, tab: .changes) }
    }

    func testRenderHomeKnowledgeInstructions() async throws {
        let repo = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-code-home-\(UUID().uuidString)/seedling")
        try FileManager.default.createDirectory(at: repo, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: repo.deletingLastPathComponent()) }
        try """
        # Seedling

        - Keep modules small and name them for what they own.
        - Run the unit tests before saying a change is done.
        - Ask before adding a dependency.
        """.write(to: repo.appendingPathComponent("AGENTS.md"), atomically: true, encoding: .utf8)
        var scenario = SidebarScenario.fourWorkspaces
        scenario.codeRootPath = repo.path
        try await render("code-3-home-knowledge-instructions", scenario: scenario) {
            $0.presentProjectHome(repo.path, section: .instructions)
        }
    }

    func testRenderHomeSettingsGeneral() async throws {
        try await render("code-3-home-settings-general") { $0.presentProjectHome(SidebarScenario.codeRoot, section: .general) }
    }

    func testRenderHomeSettingsShell() async throws {
        try await render("code-3-home-settings-shell") { $0.presentProjectHome(SidebarScenario.codeRoot, section: .shell) }
    }

    /// A workspace without a runtime: Ready/Working/Asleep chip, the chats it has, "Start" where a pane needs it.
    func testRenderAsleepHome() async throws {
        let harbor = "\(SidebarScenario.developerRoot)/harbor"
        try await render("code-4-home-asleep-chats") { $0.presentProjectHome(harbor, tab: .chats) }
        try await render("code-4-home-asleep-settings") { $0.presentProjectHome(harbor, section: .mcp) }
    }

    /// The Settings window in Code: no "This project" group any more.
    func testRenderSettingsWindowInCode() async throws {
        try await render("code-5-settings-window") { $0.presentSettings(.appearance) }
    }

    /// The same answer in both tabs: Code sets body text in the sans, Chat in the serif; headings stay serif.
    static let proseFaceMessages: [(role: String, text: String)] = [
        (role: "user", text: "Why do short watering intervals never get a new slot?"),
        (role: "assistant", text: """
        The bug is in `next_watering_slot()`: it computes the rest time in minutes but compares it with a timestamp \
        in seconds, so beds with a short interval never got a new slot.

        ## What I changed

        - `planner/schedule.py`: the rest time becomes one `timedelta` instead of `* 60` in three places.
        - Frost days are skipped before a slot is handed out.
        - New test `test_short_interval_gets_slot` covers a 20-minute interval.

        ```python
        def next_watering_slot(bed: Bed, now: datetime) -> datetime:
            slot = bed.last_watered + timedelta(minutes=bed.rest_minutes)
            while is_frost_day(slot.date()):
                slot += timedelta(days=1)
            return max(slot, now)
        ```

        | Bed | Interval | Next slot |
        | --- | --- | --- |
        | Herbs | 20 min | 06:20 |
        | Tomatoes | 2 h | 08:00 |

        All 14 tests in `tests/test_schedule.py` pass. One question is open: should frost days also apply to \
        greenhouse beds? `Bed.outdoor` decides that today, and older rows still hold `None`.
        """)
    ]

    func testRenderCodeTranscriptProseFace() async throws {
        var scenario = SidebarScenario.fourWorkspaces
        scenario.openMessages = Self.proseFaceMessages
        try await renderTranscript("code-7-transcript-prose", scenario: scenario)
    }

    func testRenderChatTranscriptProseFace() async throws {
        var scenario = SidebarScenario.threeProjects
        scenario.openMessages = Self.proseFaceMessages
        try await renderTranscript("code-7-chat-transcript-prose", scenario: scenario)
    }

    /// Tall enough that the whole exchange, question to composer, is on screen.
    private func renderTranscript(_ name: String, scenario: SidebarScenario) async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let (manager, processes) = try pooledRuntimes(["seedling"])
            defer { processes.forEach { $0.terminate() } }
            let world = try SidebarWorld(
                scheme: scheme, scenario: scenario, size: CGSize(width: 1280, height: 1180), runtimeManager: manager
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme)
            world.close()
        }
    }

    /// The Chat tab for comparison: unchanged.
    func testRenderChatSidebarAndHome() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(scheme: scheme, scenario: .threeProjects)
            try await world.write(to: dir, name: "code-6-chat-sidebar", scheme: scheme)
            world.close()
        }
        let provider = FilesRenderStub(projectId: "garden")
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: .gardenHome, size: CGSize(width: 1280, height: 800), libraryProvider: provider
            ) { $0.presentProjectHome("garden", tab: .chats) }
            try await world.writeWindow(to: dir, name: "code-6-chat-home", scheme: scheme)
            world.close()
        }
    }
}

/// Opt-in renders of the Code tab's start page and the title screen (same switch as above): light + dark, the
/// real `ContentView` / `WelcomeView` in an offscreen window. The folders are made on disk — a folder that is
/// gone is never prefilled — under a temp root with invented names.
@MainActor
final class CodeStartSnapshotTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-start-\(UUID().uuidString)/alice/Developer")
        for name in ["seedling", "kiln", "harbor", "lantern"] {
            try FileManager.default.createDirectory(at: root.appendingPathComponent(name), withIntermediateDirectories: true)
        }
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent().deletingLastPathComponent())
    }

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func recents(_ names: [String]) -> RecentProjectsStore {
        let store = RecentProjectsStore(defaults: InMemoryDefaults())
        for name in names.reversed() { store.add(root.appendingPathComponent(name)) }
        return store
    }

    private func render(
        _ name: String, recentNames: [String], folder: String?, lastUsed: String? = nil, draft: String?, size: CGSize = CGSize(width: 1280, height: 800),
        showsInspector: Bool = false
    ) async throws {
        let dir = try outputDirectory()
        var scenario = SidebarScenario(projects: [], chats: [])
        scenario.surface = "code"
        scenario.openChat = ""
        for scheme in [ColorScheme.light, .dark] {
            let store = recents(recentNames)
            let world = try SidebarWorld(scheme: scheme, scenario: scenario, size: size, showsInspector: showsInspector, recentProjects: store, pinnedDefaults: [MokunDefaultsKey.lastCodeWorkspacePath: lastUsed ?? ""]) {
                $0.surfaceMode = .code
                $0.showCodeStart(folder: folder.map { self.root.appendingPathComponent($0).path }, draft: draft)
            }
            try await world.writeWindow(to: dir, name: name, scheme: scheme)
            world.close()
        }
    }

    func testRenderNoFolder() async throws {
        try await render("start-1-no-folder", recentNames: [], folder: nil, draft: nil)
        try await render("start-1b-no-folder-typed", recentNames: [], folder: nil, draft: "Add a dark mode to the settings page")
    }

    func testRenderPrefilledWithRecents() async throws {
        try await render(
            "start-2-prefilled", recentNames: ["seedling", "kiln", "harbor", "lantern"], folder: nil,
            lastUsed: root.appendingPathComponent("seedling").path, draft: "Add a dark mode to the settings page"
        )
    }

    func testRenderPrefilledWithoutRecents() async throws {
        try await render("start-3-prefilled-no-recents", recentNames: [], folder: "kiln", draft: nil)
    }

    func testRenderChosenFromTheNewChatRow() async throws {
        try await render("start-4-other-folder", recentNames: ["seedling", "kiln", "harbor", "lantern"], folder: "harbor", draft: nil)
    }

    func testRenderNarrow() async throws {
        try await render(
            "start-5-narrow", recentNames: ["seedling", "kiln", "harbor"], folder: nil,
            lastUsed: root.appendingPathComponent("seedling").path, draft: "Add a dark mode to the settings page", size: CGSize(width: 760, height: 700)
        )
    }

    /// Nothing is cut off while the window shrinks to its minimum, with and without the file explorer beside the page.
    func testRenderNarrowestWindows() async throws {
        for width in [CGFloat(640), 800] {
            try await render(
                "start-6-narrow-\(Int(width))", recentNames: ["seedling", "kiln"], folder: "seedling",
                lastUsed: root.appendingPathComponent("seedling").path, draft: "Add a dark mode to the settings page",
                size: CGSize(width: width, height: 700)
            )
            try await render(
                "start-7-narrow-inspector-\(Int(width))", recentNames: ["seedling", "kiln"], folder: "seedling",
                lastUsed: root.appendingPathComponent("seedling").path, draft: nil,
                size: CGSize(width: width, height: 700), showsInspector: true
            )
        }
    }

    /// The file editor in its own column beside the chat, then exclusive at the narrowest width.
    func testRenderEditorColumn() async throws {
        let dir = try outputDirectory()
        let scenario = SidebarScenario.fourWorkspaces
        for width in [CGFloat(1_100), 900, 640] {
            let editor = WorkspaceEditorStore()
            let world = try SidebarWorld(
                scheme: .light, scenario: scenario, size: CGSize(width: width, height: 700), editorStore: editor
            ) {
                $0.surfaceMode = .code
            }
            editor.openFile(workspaceRoot: scenario.codeRootPath, relativePath: "index.html")
            try await world.writeWindow(to: dir, name: "editor-column-\(Int(width))", scheme: .light)
            world.close()
        }
    }

    func testRenderTitleScreen() async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let appRoot = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-start-welcome-\(UUID().uuidString)")
            defer { try? FileManager.default.removeItem(at: appRoot) }
            let size = CGSize(width: 960, height: 700)
            let view = WelcomeView()
                .environment(MokunAppState())
                .environment(RuntimeManager())
                .environment(recents(["seedling", "kiln"]))
                .environment(ChatProjectStore(appSupportRoot: appRoot, defaults: InMemoryDefaults()))
                .environment(\.colorScheme, scheme)
                .frame(width: size.width, height: size.height)
                .shellWindowBackground()
            let host = NSHostingView(rootView: view)
            host.frame = NSRect(origin: .zero, size: size)
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            let window = NSWindow(contentRect: host.frame, styleMask: [.titled, .fullSizeContentView], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            window.orderFrontRegardless()
            try await Task.sleep(for: .milliseconds(1200))
            host.layoutSubtreeIfNeeded()
            host.displayIfNeeded()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:]))
                .write(to: dir.appendingPathComponent("start-6-title-screen-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }
}

extension SidebarScenario {
    /// Four workspaces: the open `seedling` (branch-named chats, a worktree chat), `kiln` with a running chat,
    /// and two without a runtime.
    static let fourWorkspaces: SidebarScenario = {
        var scenario = SidebarScenario(
            projects: [],
            chats: [
                Chat(id: "chat-open", title: "Fix the flaky date test", project: nil, ageMinutes: 6, branch: "fix/date-test"),
                Chat(id: "s2", title: "Rename the settings module", project: nil, ageMinutes: 60 * 3, branch: "main"),
                Chat(
                    id: "s3", title: "Try the new parser", project: nil, ageMinutes: 60 * 8, branch: "wt/new-parser",
                    worktree: "/Users/alice/Developer/seedling-wt/new-parser"
                ),
                Chat(id: "s4", title: "Why does CI cache miss?", project: nil, ageMinutes: 60 * 28, branch: "main"),
                Chat(id: "k1", title: "Port the glaze table to JSON", project: "kiln", ageMinutes: 30, branch: "feat/glaze-json"),
                Chat(id: "k2", title: "Firing curve off by one", project: "kiln", ageMinutes: 60 * 5, branch: "main"),
                Chat(id: "h1", title: "Tide table fails on leap days", project: "harbor", ageMinutes: 60 * 20, branch: "fix/leap-day"),
                Chat(id: "h2", title: "Add a mooring fee report", project: "harbor", ageMinutes: 60 * 70, branch: "main"),
                Chat(id: "l1", title: "Dim the lantern at dusk", project: "lantern", ageMinutes: 60 * 100, branch: "main")
            ]
        )
        scenario.surface = "code"
        return scenario
    }()
}
