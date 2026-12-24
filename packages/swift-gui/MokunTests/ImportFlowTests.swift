import SwiftUI
import XCTest
@testable import Mokun

final class ImportModelsTests: XCTestCase {
    private func decodePreview(_ json: String) throws -> ImportPreview {
        try JSONDecoder().decode(ImportPreview.self, from: Data(json.utf8))
    }

    private let sample = """
    {"previewId":"p1","app":"chatgpt","sorted":true,
     "profile":{"preferredName":"Alex","aboutUser":"Designer in Berlin"},
     "style":{"answerLength":"brief","answerEmoji":false},
     "memories":[
       {"id":"m1","text":"Works on a design system","category":"context","date":"2025-03-14T00:00:00.000Z",
        "flags":{"secret":false,"past":false},"defaultKeep":true},
       {"id":"m2","text":"Key is abc","flags":{"secret":true,"past":false},"defaultKeep":false},
       {"id":"m3","text":"Old plan","flags":{"secret":false,"past":false,"supersededBy":"m1"},"defaultKeep":true},
       {"id":"m4","text":"Trip next week","flags":{"secret":false,"past":true},"defaultKeep":true}],
     "projects":[{"id":"pr1","name":"Redesign","hasInstructions":true,"fileCount":2,"conversationCount":4}],
     "looseConversations":{"count":10,"earliest":"2024-01-05T10:00:00.000Z","latest":"2025-05-20T10:00:00.000Z"},
     "customInstructions":"Be brief.","skipped":1}
    """

    func testAPreviewDecodesFromTheWire() throws {
        let preview = try decodePreview(sample)
        XCTAssertEqual(preview.app, .chatgpt)
        XCTAssertEqual(preview.memories.count, 4)
        XCTAssertEqual(preview.totalChats, 14)
        XCTAssertEqual(preview.profile?.preferredName, "Alex")
        XCTAssertNil(preview.projects.first?.nameFromChat, "a runtime that names every project sends no flag")
    }

    func testTheArchiveSaysWhatStaysBehind() throws {
        let full = try decodePreview(sample)
        XCTAssertNil(full.leftOut)
        XCTAssertEqual(ImportCountText.leftOutLine(full)?.contains("1"), true, "an unreadable item is said")
        let nothing = try decodePreview(sample.replacingOccurrences(of: "\"skipped\":1", with: "\"skipped\":0"))
        XCTAssertNil(ImportCountText.leftOutLine(nothing))
        let some = try decodePreview(sample.replacingOccurrences(
            of: "\"skipped\":1", with: "\"skipped\":0,\"leftOut\":{\"images\":17,\"files\":0,\"chats\":4}"
        ))
        let line = try XCTUnwrap(ImportCountText.leftOutLine(some))
        XCTAssertTrue(line.contains("17") && line.contains("4"))
        XCTAssertFalse(line.contains("0"), "zero counts stay out")
    }

    func testTheArchiveSaysWhatTheExportDoesNotSayAboutItsProjects() throws {
        XCTAssertNil(ImportCountText.projectsNote(try decodePreview(sample)))
        let unlinked = try decodePreview(sample.replacingOccurrences(of: "\"looseConversations\"", with: "\"projectChatsUnknown\":true,\"looseConversations\""))
        XCTAssertNotNil(ImportCountText.projectsNote(unlinked))
    }

    func testAProjectLineLeavesOutWhatIsNotThere() {
        let project = { (chats: Int, files: Int) in
            ImportPreviewProject(id: "p", name: "P", nameFromChat: nil, hasInstructions: false, fileCount: files, conversationCount: chats)
        }
        XCTAssertEqual(ImportCountText.projectLine(project(0, 0)), "")
        XCTAssertFalse(ImportCountText.projectLine(project(0, 3)).contains("0"))
    }

    func testEveryExportSourceHasAGuideAndAMark() {
        let sources: [ImportApp] = [.chatgpt, .claude, .gemini, .openWebui, .librechat, .lmstudio]
        XCTAssertEqual(ImportApp.allCases.filter { $0.exportGuide != nil }, sources)
        XCTAssertEqual(ImportApp.allCases.filter { $0.markId != nil }, sources)
    }

    func testAnAppFromANewerRuntimeReadsAsOther() throws {
        XCTAssertEqual(try JSONDecoder().decode([ImportApp].self, from: Data("[\"open-webui\",\"someday\"]".utf8)), [.openWebui, .other])
    }

    func testTheDraftTicksOnlyWhatMayStay() throws {
        let draft = ImportReviewDraft(preview: try decodePreview(sample))
        XCTAssertEqual(draft.rows.map(\.keep), [true, false, false, true])
        XCTAssertEqual(draft.keptRows.map(\.id), ["m1", "m4"])
        XCTAssertTrue(draft.rows[1].isLocked)
        XCTAssertEqual(draft.selectedProjectIds, ["pr1"])
    }

    func testALockedRowStaysOutEvenWhenTicked() throws {
        var draft = ImportReviewDraft(preview: try decodePreview(sample))
        draft.rows[1].keep = true
        XCTAssertFalse(draft.keptRows.contains { $0.id == "m2" })
    }

    func testEmptiedTextAndBlankProfileFieldsAreNotSent() throws {
        var draft = ImportReviewDraft(preview: try decodePreview(sample))
        draft.rows[0].text = "   "
        XCTAssertEqual(draft.keptRows.map(\.id), ["m4"])
        draft.preferredName = " "
        draft.aboutUser = ""
        XCTAssertNil(draft.profile?.preferredName)
        XCTAssertNil(draft.profile?.aboutUser)
        draft.responseInstructions = "Be brief."
        XCTAssertEqual(draft.profile?.responseInstructions, "Be brief.")
    }

    func testRemovingAChipDropsOnlyThatStyleField() throws {
        var draft = ImportReviewDraft(preview: try decodePreview(sample))
        XCTAssertEqual(draft.chips.count, 2)
        draft.remove(.length(.brief))
        XCTAssertNil(draft.style.answerLength)
        XCTAssertEqual(draft.style.answerEmoji, false)
        XCTAssertEqual(draft.chips, [.emoji(false)])
    }

    func testTheCommitCarriesOnlyTheReviewedChoice() throws {
        var request = ImportCommitRequest(previewId: "p1")
        request.memories = [(id: "m1", text: "Edited")]
        request.projectIds = ["pr1"]
        request.chats = .leaveOut
        request.profile = ImportProfile(preferredName: "Alex")
        request.style = ImportStyle()
        request.learn = (provider: "lmstudio", model: "acme")
        let wire = request.wireParams
        XCTAssertEqual(wire["chats"] as? String, "none")
        XCTAssertEqual((wire["memories"] as? [[String: String]])?.first?["text"], "Edited")
        XCTAssertEqual((wire["profile"] as? [String: Any])?["preferredName"] as? String, "Alex")
        XCTAssertNil(wire["style"], "an emptied style is not sent")
        XCTAssertNil(wire["rememberGeneralChats"])
        XCTAssertEqual((wire["learn"] as? [String: String])?["provider"], "lmstudio")
    }

    func testStatusDecodesBatchesAndLearning() throws {
        let json = """
        {"batches":[{"batchId":"b1","app":"claude","createdAt":"2026-12-10T09:30:00.000Z",
                     "counts":{"memories":5,"projects":2,"chats":11}}],
         "learning":{"batchId":"b1","done":3,"total":11}}
        """
        let status = try JSONDecoder().decode(ImportStatus.self, from: Data(json.utf8))
        XCTAssertEqual(status.batches.first?.app, .claude)
        XCTAssertNotNil(status.batches.first?.createdDate)
        XCTAssertEqual(status.learning?.total, 11)
    }

    func testSessionRowsCarryTheirImportOrigin() throws {
        let json = #"{"id":"s1","updatedAt":1,"importedFrom":{"app":"gemini","batchId":"b9"}}"#
        let row = try JSONDecoder().decode(SessionSummary.self, from: Data(json.utf8))
        XCTAssertEqual(row.importedFrom?.assistant, .gemini)
        XCTAssertEqual(row.importedFrom?.batchId, "b9")
        let plain = try JSONDecoder().decode(SessionSummary.self, from: Data(#"{"id":"s2","updatedAt":1}"#.utf8))
        XCTAssertNil(plain.importedFrom)
    }

    func testADropStartsOnlyWithExportsAndFolders() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let zip = dir.appendingPathComponent("export.ZIP")
        let json = dir.appendingPathComponent("conversations.json")
        let text = dir.appendingPathComponent("notes.txt")
        let folder = dir.appendingPathComponent("chats", isDirectory: true)
        for file in [zip, json, text] { try Data("x".utf8).write(to: file) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let accepted = ImportFilePicker.accepted([zip, json, text, folder, try XCTUnwrap(URL(string: "https://example.test/a.zip"))])
        XCTAssertEqual(accepted, [zip, json, folder].map(\.path))
    }

    func testCountsReadAsANaturalListWithoutZeros() {
        let text = ImportCountText.list(ImportCounts(memories: 5, projects: 0, files: 0, chats: 12))
        XCTAssertTrue(text.contains("5"))
        XCTAssertTrue(text.contains("12"))
        XCTAssertFalse(text.contains("0 projects"))
    }
}

@MainActor
private final class UndoPort: ImportBatchesPort {
    var answer = ImportUndoResult(success: true, error: nil, kept: nil)

    func importStatus() async throws -> ImportStatus { ImportStatus(batches: [], learning: nil) }
    func undoImport(batchId: String) async throws -> ImportUndoResult { answer }
}

@MainActor
final class ImportUndoTests: XCTestCase {
    private let batch = ImportBatch(
        batchId: "b1", app: .chatgpt, createdAt: "2026-03-04T10:15:00.000Z",
        counts: .init(memories: 1, projects: 1, chats: 2)
    )

    private func kept() throws -> ImportKept {
        let json = """
        {"chats":[{"id":"c1","title":"Harbour cafes"},{"id":"c2"}],"projects":[{"id":"p1","name":"Balcony"}]}
        """
        return try JSONDecoder().decode(ImportKept.self, from: Data(json.utf8))
    }

    func testWhatStayedIsNamedAfterAnUndoThatFailedToo() async throws {
        let port = UndoPort()
        port.answer = ImportUndoResult(success: false, error: "Some files are in use.", kept: try kept())
        let model = ImportBatchesModel()

        await model.undo(batch, apiService: port)

        XCTAssertEqual(model.failure, "Some files are in use.")
        let lines = ImportBatchesModel.keptLines(try XCTUnwrap(model.kept))
        XCTAssertEqual(lines.count, 2)
        XCTAssertTrue(lines[0].contains("Harbour cafes"))
        XCTAssertTrue(lines[0].contains(String(localized: "Untitled chat")))
        XCTAssertTrue(lines[1].contains("Balcony"))
    }

    func testAnUndoThatLeftNothingClearsTheNotice() async throws {
        let port = UndoPort()
        port.answer = ImportUndoResult(success: true, error: nil, kept: try kept())
        let model = ImportBatchesModel()
        await model.undo(batch, apiService: port)

        port.answer = ImportUndoResult(success: true, error: nil, kept: nil)
        await model.undo(batch, apiService: port)

        XCTAssertNil(model.kept)
    }

    func testAKindWithoutEntriesHasNoLine() {
        let kept = ImportKept(chats: [], projects: [.init(id: "p1", name: "Balcony")])

        XCTAssertEqual(ImportBatchesModel.keptLines(kept).count, 1)
    }
}

/// Opt-in renders of an export's preview and of an imported chat in the chat window, light + dark. Skipped unless
/// the runner gets `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`. The content is invented; a local JSON file shows a real
/// one, which never enters the repository: `TEST_RUNNER_MOKUN_SNAPSHOT_CHAT` (`{title, messages: [{role, text}]}`),
/// `TEST_RUNNER_MOKUN_SNAPSHOT_IMPORT_PREVIEW` (what `previewImport` answered).
@MainActor
final class ImportedChatSnapshotTests: XCTestCase {
    private static let inventedPreview = """
    {"previewId":"p1","app":"chatgpt","sorted":false,"memories":[],
     "projects":[{"id":"a","name":"Cafes at the harbour","nameFromChat":true,"hasInstructions":false,"fileCount":0,"conversationCount":9}],
     "looseConversations":{"count":120,"earliest":"2024-01-05T10:00:00.000Z","latest":"2025-05-20T10:00:00.000Z"},
     "skipped":0,"leftOut":{"images":17,"files":3,"chats":1}}
    """

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    func testRenderArchivePreview() async throws {
        let dir = try outputDirectory()
        let file = ProcessInfo.processInfo.environment["MOKUN_SNAPSHOT_IMPORT_PREVIEW"]
        let json = try file.map { try Data(contentsOf: URL(fileURLWithPath: $0)) } ?? Data(Self.inventedPreview.utf8)
        let preview = try JSONDecoder().decode(ImportPreview.self, from: json)
        let model = ImportFlowModel(archive: preview, paths: ["/Users/alice/Downloads/export.zip"])
        try await write("import-preview", to: dir) { ImportArchiveView(model: model) }
        try await write("import-chooser", to: dir) { ImportChooserView(model: ImportFlowModel()) }
    }

    func testRenderImportSettingsPage() async throws {
        let dir = try outputDirectory()
        try await write("import-settings", to: dir) { SettingsPage(scrolls: false) { ImportedFromAssistantsSection() } }
        try await write("import-settings-code", to: dir) { ImportGoesToChatNote().frame(height: 120) }
    }

    private func write(_ name: String, to dir: URL, @ViewBuilder content: () -> some View) async throws {
        let view = content()
        for scheme in [ColorScheme.light, .dark] {
            let host = NSHostingView(rootView: view
                .environment(MokunAPIService.shared)
                .environment(MokunAppState())
                .environment(RuntimeManager())
                .environment(RecentProjectsStore())
                .environment(ChatProjectStore())
                .environment(\.colorScheme, scheme)
                .padding(32)
                .frame(width: 980)
                .shellWindowBackground())
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: host.fittingSize)
            let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            window.orderFrontRegardless()
            try await Task.sleep(for: .milliseconds(800))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    private struct Transcript: Decodable {
        struct Message: Decodable {
            let role: String
            let text: String
        }
        let title: String
        let messages: [Message]
    }

    private static let invented = Transcript(title: "Cafes at the harbour", messages: [
        .init(role: "user", text: "Where should Mara eat at the harbour?"),
        .init(role: "assistant", text: """
        Two places are open **all day**:

        1. **Blue Cup**: small and quiet. ([harbour.example](https://harbour.example/blue-cup))
        2. **Pier Nine**: good fish, often full. ([harbour.example](https://harbour.example/pier-nine))
        """)
    ])

    func testRenderImportedChat() async throws {
        let dir = try outputDirectory()
        let transcript = try ProcessInfo.processInfo.environment["MOKUN_SNAPSHOT_CHAT"].map {
            try JSONDecoder().decode(Transcript.self, from: Data(contentsOf: URL(fileURLWithPath: $0)))
        } ?? Self.invented
        var scenario = SidebarScenario(
            projects: [.init(id: "chatgpt", name: "ChatGPT", icon: "coffee", color: "terracotta", updatedAt: 1)],
            chats: [.init(id: "chat-open", title: transcript.title, project: "chatgpt", ageMinutes: 60 * 24 * 90)]
        )
        scenario.openMessages = transcript.messages.map { ($0.role, $0.text) }
        let opened = scenario.sessions[0]
        let row = SessionSummary(
            id: opened.id, title: opened.title, updatedAt: opened.updatedAt, messageCount: transcript.messages.count,
            projectName: opened.projectName, workspaceRoot: opened.workspaceRoot, projectId: opened.projectId,
            projectIcon: opened.projectIcon, projectColor: opened.projectColor,
            importedFrom: SessionImportOrigin(app: "chatgpt", batchId: "batch")
        )
        for scheme in [ColorScheme.light, .dark] {
            let world = try SidebarWorld(scheme: scheme, scenario: scenario, size: CGSize(width: 1280, height: 900)) { _ in
                MokunAPIService.shared.cachedSessions = [row]
            }
            try await world.writeWindow(to: dir, name: "imported-chat", scheme: scheme)
            world.close()
        }
    }
}
