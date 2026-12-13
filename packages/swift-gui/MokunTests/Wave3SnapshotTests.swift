import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Opt-in renders of the sidebar reorder drag, the automation home project, the project home's preview lines
/// (`MOKUN_VISUAL_SNAPSHOT_DIR`, light + dark, offscreen). Every name, address and chat is invented.
@MainActor
final class Wave3SnapshotTests: XCTestCase {
    private func directory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func render<Content: View>(_ name: String, width: CGFloat, padding: CGFloat = 16, @ViewBuilder _ content: () -> Content) async throws {
        let dir = try directory()
        let built = content()
        for scheme in [ColorScheme.light, .dark] {
            let page = built
                .padding(padding)
                .frame(width: width, alignment: .topLeading)
                .fixedSize(horizontal: false, vertical: true)
                .background(MokunTheme.windowBackground)
                .environment(MokunAppState())
                .environment(MokunAPIService.shared)
                .environment(RuntimeManager())
                .environment(RecentProjectsStore())
                .environment(ChatProjectStore())
                .environment(BrowserPaneStore())
                .environment(\.colorScheme, scheme)
            let host = NSHostingView(rootView: AnyView(page))
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            let fitting = host.fittingSize
            host.frame = NSRect(origin: .zero, size: NSSize(width: width, height: max(fitting.height, 40)))
            let window = NSWindow(contentRect: host.frame, styleMask: [.borderless], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            try await Task.sleep(for: .milliseconds(500))
            host.layoutSubtreeIfNeeded()
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:]))
                .write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    // MARK: Fixtures

    private func project(_ id: String, name: String, pinned: Bool = false, color: String? = nil, icon: String? = nil) -> ChatProject {
        ChatProject(
            id: id, name: name, summary: "", instructions: nil, pinned: pinned ? true : nil, icon: icon, color: color,
            rootPath: "/Users/alice/Projects/\(id)", createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: []
        )
    }

    private var projects: [ChatProject] {
        [
            project("kiln", name: "Kiln glaze notes", pinned: true, color: "orange"),
            project("garden", name: "Garden fair", pinned: true, color: "green"),
            project("harbor", name: "Harbor ferry timetable", color: "blue"),
            project("quarry", name: "Quarry map", color: "purple"),
            project("seedling", name: "Seedling tracker", color: "teal"),
            .sharedChatPlaceholder(rootPath: "/Users/alice/Chat Workspace")
        ]
    }

    private func chat(_ id: String, _ title: String, in projectId: String, minutes: Double, preview: String? = nil) -> SessionSummary {
        SessionSummary(
            id: id, title: title, updatedAt: SessionSummary.nowMillis - minutes * 60_000, messageCount: 4, projectName: nil,
            workspaceRoot: nil, projectId: projectId, preview: preview
        )
    }

    // MARK: Reorder

    private func tree(slot: ProjectDropSlot?, held: String?, defaults: UserDefaults) -> some View {
        let sessions = [
            chat("k1", "Cone 6 glaze test", in: "kiln", minutes: 20), chat("g1", "Stall layout", in: "garden", minutes: 90),
            chat("h1", "Winter timetable", in: "harbor", minutes: 600)
        ]
        let model = ProjectReorderModel()
        if let held { model.begin(held) }
        model.show(slot)
        let built = ChatProjectTree.build(sessions: sessions, projects: projects)
        return ProjectTreeList(
            tree: built, disclosure: ProjectTreeDisclosure(defaults: defaults), openSessionId: nil, openProjectId: nil, openHomeId: nil,
            attention: { _ in ProjectAttention() }, onOpen: { _ in }, onNewChat: { _ in },
            reorder: model, onReorder: { _ in },
            menu: { _, _ in EmptyView() }, chatRow: { Text($0.title ?? "") }
        )
        .frame(width: 252)
    }

    func testRenderTreeMidDrag() async throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "wave3.tree.\(UUID().uuidString)"))
        try await render("tree-a-drag-before", width: 300) {
            tree(slot: ProjectDropSlot(targetId: "harbor", after: false), held: "seedling", defaults: defaults)
        }
        try await render("tree-b-drag-after", width: 300) {
            tree(slot: ProjectDropSlot(targetId: "garden", after: true), held: "kiln", defaults: defaults)
        }
        try await render("tree-c-rest", width: 300) { tree(slot: nil, held: nil, defaults: defaults) }
    }

    // MARK: Automation home

    private func editorModel(home: AgentHomeChoice, saved: Bool = true) -> AgentEditorModel {
        let api = StubAgentsAPI()
        var draft = AgentDraft()
        draft.title = "Water the beds"
        draft.name = "water-the-beds"
        draft.prompt = "Every morning, check the weather and remind me to water the beds."
        draft.home = home
        if saved {
            draft.savedName = "water-the-beds"
            draft.savedHome = home
        }
        let model = AgentEditorModel(api: api, draft: draft, takenNames: [])
        model.homes = AgentHomeCatalog(records: projects, onScreenProjectId: nil)
        return model
    }

    func testRenderAutomationHomeRows() async throws {
        let withProject = editorModel(home: AgentHomeChoice(projectId: "garden"))
        let none = editorModel(home: AgentHomeChoice())
        let callable = editorModel(home: AgentHomeChoice(projectId: nil, callable: true))
        try await render("agent-a-home-closed", width: 620) {
            VStack(alignment: .leading, spacing: 20) {
                settingsSection("Name") { AgentHomeRows(model: withProject) }
                settingsSection("Name") { AgentHomeRows(model: none) }
                settingsSection("Name") { AgentHomeRows(model: callable) }
            }
        }
        let open = editorModel(home: AgentHomeChoice(projectId: "garden"))
        try await render("agent-b-home-picker-open", width: 620) {
            VStack(alignment: .trailing, spacing: 8) {
                settingsSection("Name") { AgentHomeRows(model: open) }
                MokunMenuSurface(
                    content: AnyView(AgentHomeMenuRows(model: open, homes: open.homes ?? AgentHomeCatalog())),
                    dismiss: {}
                )
            }
        }
    }

    func testRenderTheFullEditor() async throws {
        let model = editorModel(home: AgentHomeChoice())
        try await render("agent-c-editor-no-project", width: 900, padding: 0) {
            AgentEditorView(model: model, catalogGroups: [], onBack: {}, onDelete: nil).frame(height: 760)
        }
    }

    // MARK: Automations list

    private func listAgent(_ name: String, title: String, home: String?, callable: Bool = false) -> AgentSummary {
        AgentSummary(
            name: name, projectId: home ?? ChatProject.sharedChatId, homeProjectId: home, homeProjectName: nil, callable: callable,
            title: title, description: "d", prompt: "p",
            triggers: [.schedule(AgentSchedule(every: .day, at: "08:00"))]
        )
    }

    func testRenderAutomationsListWithTagsAndFilter() async throws {
        let model = AgentsViewModel(api: StubAgentsAPI())
        model.homes = AgentHomeCatalog(records: projects, onScreenProjectId: nil)
        let agents = [
            listAgent("water", title: "Water the beds", home: "garden"),
            listAgent("fair", title: "Fair ticket check", home: "garden"),
            listAgent("ferry", title: "Ferry delay watch", home: "harbor"),
            listAgent("brief", title: "Morning briefing", home: nil, callable: true)
        ]
        try await render("agent-d-list-tags-filter", width: 760) {
            settingsSection("Your automations", accessory: {
                AgentHomeFilterMenu(viewModel: self.filterModel(model, agents))
            }) {
                ForEach(agents) { agent in
                    AgentListRow(
                        agent: agent, homeProject: model.homeTag(of: agent), pending: [], didNotRun: nil,
                        onEdit: {}, onCheck: {}, onRunNow: {}, onSetPaused: { _ in }, onDelete: {}
                    )
                }
            }
        }
    }

    private func filterModel(_ model: AgentsViewModel, _ agents: [AgentSummary]) -> AgentsViewModel {
        let api = StubAgentsAPI()
        api.agents = agents
        let loaded = AgentsViewModel(api: api)
        loaded.homes = model.homes
        loaded.load()
        return loaded
    }

    // MARK: Preview lines

    func testRenderProjectHomeChatRowsWithPreviews() async throws {
        let rows = [
            chat("a", "Stall layout", in: "garden", minutes: 5, preview: "Here is a plan for the four stalls: seeds at the entrance, tools on the left, the talks tent at the back."),
            chat("b", "Ticket prices", in: "garden", minutes: 300, preview: "The early-bird price is 8 euros and the door price 12; children under twelve are free."),
            chat("c", "Volunteer list", in: "garden", minutes: 3000)
        ]
        try await render("home-a-preview-lines", width: 760) {
            VStack(spacing: 2) {
                ForEach(rows) { session in
                    SessionListRow(
                        session: session, isSelected: false,
                        homeDetail: SessionRowHomeDetail(subtitle: session.preview, fileCount: session.id == "a" ? 2 : 0, dateText: session.id == "a" ? "5 min" : "Yesterday"),
                        isRenaming: false, renameText: .constant(""), onTap: {}, onRenameCommit: {}, onRenameCancel: {},
                        onRenameStart: {}, onDelete: {}
                    )
                }
            }
        }
    }
}
