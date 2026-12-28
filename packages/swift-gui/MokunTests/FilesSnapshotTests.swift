import MokunGUIKit
import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// Invented files for the renders of the Files list: the lists the runtime would answer for the three projects of
/// the sidebar scenario, with files kept in the project and files still in their chat.
@MainActor
final class FilesRenderStub: ProjectArtifactsProviding {
    let projectId: String
    let differing: Int
    var chatFiles: [ChatFileEntry] = []
    var sessionRoot = "/tmp/mokun-files-render/chats/chat-open"
    /// The project lists no file at all.
    var hidesEntries = false

    init(projectId: String, differing: Int = 0) {
        self.projectId = projectId
        self.differing = differing
    }

    private static func entry(
        _ project: String, _ path: String, session: String?, title: String?, age: Double, origin: LibraryOrigin? = nil,
        inContext: Bool = false
    ) -> ProjectArtifactEntry {
        let kept = path.hasPrefix("library/")
        let area: ChatFileEntry.Area = kept ? .library : (path.hasPrefix("documents/") ? .document : .session)
        return ProjectArtifactEntry(
            file: ChatFileEntry(
                path: path, area: area, absolutePath: "/tmp/mokun-files-render/\(project)/\(path)",
                size: 48_000, modifiedAt: Date().timeIntervalSince1970 * 1000 - age * 60_000, promoted: kept,
                sourceSessionId: kept ? session : nil, origin: origin, inContext: inContext
            ),
            projectId: project, sessionId: session, sessionTitle: title
        )
    }

    static let all: [ProjectArtifactEntry] = [
        entry("garden", "artifacts/beds/beds.html", session: "chat-open", title: "Plan the raised beds", age: 12),
        entry("garden", "library/planting-calendar/calendar.html", session: "chat-open", title: "Plan the raised beds", age: 30, origin: .chat(sessionId: "chat-open"), inContext: true),
        entry("garden", "documents/seed-list.pdf", session: nil, title: nil, age: 700, origin: .user, inContext: true),
        entry("garden", "artifacts/tomato-shade/notes.md", session: "g2", title: "Which tomatoes for shade?", age: 55),
        entry("garden", "library/bed-layout/layout.png", session: "g3", title: "Compost ratios", age: 400, origin: .chat(sessionId: "g3")),
        entry("garden", "library/watering-plan/plan.pdf", session: "g4", title: "Watering schedule for July", age: 900, origin: .automation(name: "Weekly digest"), inContext: true),
        entry("garden", "library/seed-catalog/catalog.pdf", session: nil, title: nil, age: 1100, origin: .user),
        entry("garden", "library/brand-palette/palette.png", session: nil, title: nil, age: 1300, origin: .design(designProjectId: "d1", designName: "Quarterly template", folderName: "Brand")),
        entry("garden", "skill_output/seed-order.xlsx", session: "g4", title: "Watering schedule for July", age: 1500),
        entry("report", "library/revenue-table/revenue.xlsx", session: "r1", title: "Summarize the revenue table", age: 200, origin: .chat(sessionId: "r1")),
        entry("report", "artifacts/charts/q3.png", session: "r1", title: "Summarize the revenue table", age: 40),
        entry("report", "artifacts/summary/summary.docx", session: "r2", title: "Draft the executive summary", age: 95),
        entry("report", "library/board-deck/deck.pptx", session: "r1", title: "Summarize the revenue table", age: 600, origin: .chat(sessionId: "r1")),
        entry(
            "report", "library/glossary/terms.md", session: nil, title: nil, age: 2000,
            origin: .design(designProjectId: "d1", designName: "Quarterly template", folderName: "Brand")
        ),
        entry("recipes", "artifacts/sourdough/schedule.pdf", session: "c1", title: "Sourdough starter troubleshooting", age: 320),
        entry("recipes", "library/conversion-chart/chart.png", session: "c3", title: "Convert cups to grams", age: 3600, origin: .chat(sessionId: "c3"))
    ]

    func listProjectArtifacts(projectId: String?, scope: ProjectArtifactScope) async throws -> ProjectArtifactsListing {
        let wanted = projectId ?? self.projectId
        return ProjectArtifactsListing(
            scope: scope,
            requestedProjectId: projectId,
            projects: [
                .init(id: "garden", name: "Garden Planner", libraryRoot: "/tmp/mokun-files-render/garden/library"),
                .init(id: "report", name: "Quarterly Report", libraryRoot: "/tmp/mokun-files-render/report/library"),
                .init(id: "recipes", name: "Recipe Notebook", libraryRoot: "/tmp/mokun-files-render/recipes/library")
            ],
            entries: hidesEntries ? [] : (scope == .all ? Self.all : Self.all.filter { $0.projectId == wanted }),
            truncated: false
        )
    }

    func mergeChatLibraryCopies(projectId: String?) async throws -> ChatLibraryMerge {
        ChatLibraryMerge(merged: 0, differing: differing)
    }

    static let deleted: [DeletedProjectFile] = [
        DeletedProjectFile(
            id: "d1", ref: "library/old-plan/plan.md", name: "plan.md", deletedAt: Date().addingTimeInterval(-3 * 3600),
            expiresAt: Date().addingTimeInterval(27 * 86_400), origin: .chat(sessionId: "g3"), keptBy: "g3"
        ),
        DeletedProjectFile(
            id: "d2", ref: "library/seed-notes/notes.pdf", name: "notes.pdf", deletedAt: Date().addingTimeInterval(-2 * 86_400),
            expiresAt: Date().addingTimeInterval(25 * 86_400), origin: .user
        )
    ]

    func listDeletedProjectFiles(projectId: String) async throws -> [DeletedProjectFile] {
        projectId == "garden" ? Self.deleted : []
    }

    func listChatFiles(sessionId: String) async throws -> ChatFilesListing {
        ChatFilesListing(sessionId: sessionId, sessionRoot: sessionRoot, libraryRoot: "/tmp/mokun-files-render/library", entries: chatFiles)
    }

    func keepChatFile(sessionId: String, path: String) async throws -> ChatFileKeep {
        throw APIError.serverError("not in this render")
    }

    func removeChatLibraryEntry(sessionId: String, path: String) async throws {
        throw APIError.serverError("not in this render")
    }
}

/// Opt-in renders of the Files list (the project home's tab and the Library page), the chat's inspector
/// Overview with a transcript file card, the delete-chat sheet and the confirmation to delete a kept file, light +
/// dark. Skipped unless the runner gets `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`. Every name, path and file is invented.
@MainActor
final class FilesSnapshotTests: XCTestCase {
    private static let windowSize = CGSize(width: 1280, height: 800)

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let url = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }

    private func renderWindow(
        _ name: String,
        provider: FilesRenderStub,
        showsInspector: Bool = false,
        chatFiles: ChatFilesStore = ChatFilesStore(),
        settle: Duration = .milliseconds(2500),
        prepare: @escaping (MokunAppState) -> Void
    ) async throws {
        let dir = try outputDirectory()
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(
                scheme: scheme, scenario: .threeProjects, size: Self.windowSize, libraryProvider: provider,
                showsInspector: showsInspector, chatFiles: chatFiles, prepare: prepare
            )
            try await world.writeWindow(to: dir, name: name, scheme: scheme, settle: settle)
            world.close()
        }
    }

    func testRenderHomeFilesList() async throws {
        try await renderWindow("files-1-home-list", provider: FilesRenderStub(projectId: "garden")) {
            $0.presentProjectHome("garden", tab: .files)
        }
    }

    /// The line about older copies that differ.
    func testRenderHomeFilesListWithDifferingCopies() async throws {
        try await renderWindow("files-2-home-list-differing", provider: FilesRenderStub(projectId: "report", differing: 2)) {
            $0.presentProjectHome("report", tab: .files)
        }
    }

    func testRenderHomeFilesGrid() async throws {
        UserDefaults.standard.set(ProjectFilesViewMode.grid.rawValue, forKey: MokunDefaultsKey.projectFilesViewMode)
        defer { UserDefaults.standard.removeObject(forKey: MokunDefaultsKey.projectFilesViewMode) }
        try await renderWindow("files-3-home-grid", provider: FilesRenderStub(projectId: "garden")) {
            $0.presentProjectHome("garden", tab: .files)
        }
    }

    func testRenderHomeFilesKeptOfOneChat() async throws {
        try await renderWindow("files-4-home-kept-of-chat", provider: FilesRenderStub(projectId: "garden")) {
            $0.showKeptFiles(ofChat: "chat-open", inProject: "garden")
        }
    }

    func testRenderLibraryPage() async throws {
        try await renderWindow("files-5-library-page", provider: FilesRenderStub(projectId: "garden")) { $0.presentLibrary() }
    }

    // MARK: Chat

    /// The chat with its inspector's Overview and the cards of two files: one still in the chat, one kept.
    func testRenderChatWithInspectorAndFileCards() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-files-render-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }
        func write(_ relative: String) throws -> String {
            let url = root.appendingPathComponent(relative)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("<html><body>Raised beds</body></html>".utf8).write(to: url)
            return url.path
        }
        let beds = try write("chats/chat-open/artifacts/beds/beds.html")
        let calendar = try write("library/planting-calendar/calendar.html")
        let layout = try write("library/bed-layout/layout.html")
        let seeds = try write("chats/chat-open/skill_output/seed-order.xlsx")
        let sessionRoot = root.appendingPathComponent("chats/chat-open").path
        func file(_ path: String, _ ref: String, kept: String? = nil, keptFrom: String? = nil, age: Double) -> ChatFileEntry {
            ChatFileEntry(
                path: ref, area: ref.hasPrefix("library/") ? .library : .session, absolutePath: path, size: 18_000,
                modifiedAt: Date().timeIntervalSince1970 * 1000 - age * 60_000, promoted: kept != nil, sourceSessionId: kept,
                keptFrom: keptFrom, canOpenInDesign: ref.hasSuffix(".html")
            )
        }
        let provider = FilesRenderStub(projectId: "garden")
        provider.sessionRoot = sessionRoot
        provider.chatFiles = [
            file(beds, "artifacts/beds/beds.html", age: 12),
            file(calendar, "library/planting-calendar/calendar.html", kept: "chat-open", keptFrom: "artifacts/planting-calendar/calendar.html", age: 30),
            file(seeds, "skill_output/seed-order.xlsx", age: 50),
            file(layout, "library/bed-layout/layout.html", kept: "g3", age: 400)
        ]
        let chatFiles = ChatFilesStore(debounce: .zero)
        chatFiles.update(
            ChatFilesStore.Trigger(sessionId: "chat-open", projectRoot: root.path, messageCount: 4, filesRevision: 0, isConnected: true),
            provider: provider
        )
        await waitUntil("the chat's listing") { chatFiles.listing != nil }

        func tool(_ id: String, _ order: Int, _ written: String) -> StoreMessage {
            var message = StoreMessage(
                id: id, order: order, role: .tool, text: "[✓] Wrote \(written)", reasoning: nil, createdAt: Double(order),
                agentId: nil, toolName: "workspace_write", toolCallId: "call-\(id)", toolCalls: nil, attachmentPaths: nil,
                documentAttachments: nil, isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
            )
            message.presentation = MessagePresentation(
                kind: .tool, phase: .completed, title: "Created page", subtitle: nil, summary: "Created", icon: .document,
                argsPreview: nil, targetPath: nil, command: nil, query: nil, startedAt: 1, completedAt: 2,
                thinkingDurationMs: nil, writtenFiles: [written]
            )
            return message
        }
        let user = StoreMessage(
            id: "u1", order: 1, role: .user, text: "Plan the raised beds and give me a layout and a planting calendar.", reasoning: nil,
            createdAt: 1, agentId: nil, toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil,
            documentAttachments: nil, isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        let assistant = StoreMessage(
            id: "a1", order: 4, role: .assistant,
            text: "Here are the bed layout and a planting calendar. Keep the calendar in the project to use it from every chat.",
            reasoning: nil, createdAt: 4, agentId: nil, toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil,
            documentAttachments: nil, isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        let messages = [
            user, tool("t1", 2, beds), tool("t2", 3, sessionRoot + "/artifacts/planting-calendar/calendar.html"), assistant
        ]
        try await renderWindow(
            "files-6-chat-inspector", provider: provider, showsInspector: true, chatFiles: chatFiles
        ) { _ in
            MokunAPIService.shared.currentState?.messages = messages
            MokunAPIService.shared.currentState?.workspaceRoot = root.path
        }
    }

    func testRenderKnowledgeSourcesFilesInContext() async throws {
        try await renderWindow("files-9-sources-in-context", provider: FilesRenderStub(projectId: "garden")) {
            $0.presentProjectHome("garden", section: .sources)
        }
    }

    func testRenderSettingsDangerZoneWithArchive() async throws {
        try await renderWindow("files-10-danger-zone-archive", provider: FilesRenderStub(projectId: "garden")) {
            $0.presentProjectHome("garden", section: .general)
        }
    }

    func testRenderRecentlyDeletedList() async throws {
        let dir = try outputDirectory()
        let list = LibraryDeletedList(
            files: FilesRenderStub.deleted, chatTitles: ["g3": "Compost ratios"], isBusy: false, onRestore: { _ in }, onPurge: { _ in }
        )
        .frame(width: 980)
        .padding(16)
        try await writeCard(list, to: dir, name: "files-11-recently-deleted")
    }

    // MARK: Sheet and confirmation

    private func writeCard(_ card: some View, to dir: URL, name: String) async throws {
        for scheme in [ColorScheme.light, .dark] {
            let host = NSHostingView(rootView: AnyView(
                card.environment(MokunAPIService.shared).environment(\.colorScheme, scheme).background(MokunTheme.panelBackground)
            ))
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

    func testRenderDeleteChatSheet() async throws {
        let dir = try outputDirectory()
        let provider = FilesRenderStub(projectId: "garden")
        func entry(_ ref: String, kept: String? = nil) -> ChatFileEntry {
            ChatFileEntry(
                path: ref, area: ref.hasPrefix("library/") ? .library : .session, absolutePath: "/tmp/mokun-files-render/\(ref)",
                size: 1, modifiedAt: 1, promoted: kept != nil, sourceSessionId: kept
            )
        }
        provider.chatFiles = [
            entry("artifacts/beds/beds.html"), entry("artifacts/beds/beds.css"), entry("skill_output/seed-order.xlsx"),
            entry("uploads/bed-sketch.png"), entry("library/planting-calendar/calendar.html", kept: "chat-open")
        ]
        let model = ChatDeleteFilesModel()
        model.load(sessionId: "chat-open", provider: provider)
        await waitUntil { model.phase == .sheet }
        let sheet = ChatDeleteSheet(chatTitle: "Plan the raised beds", model: model, sessionId: "chat-open", dismiss: {}, onDelete: {})
        try await writeCard(sheet, to: dir, name: "files-7-delete-chat-sheet")
    }

    func testRenderDeleteKeptFileConfirmation() async throws {
        let dir = try outputDirectory()
        let card = MokunAlertCard(title: LocalizedStringResource("Delete “calendar.html”?"), action: .libraryRemove, dismiss: {}) {
            Button("Delete", role: .destructive) {}
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("It is deleted for every chat in this project and moves to Recently deleted in the project’s files, where you can restore it until the date shown there.")
        }
        try await writeCard(card, to: dir, name: "files-8-delete-kept-file")
    }
}
