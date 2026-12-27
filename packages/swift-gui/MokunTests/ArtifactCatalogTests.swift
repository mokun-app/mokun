import MokunGUIKit
import XCTest
import Foundation
@testable import Mokun

final class ArtifactCatalogTests: XCTestCase {
    private var workspace: URL!
    private let sessionId = "session-wetter"

    override func setUpWithError() throws {
        workspace = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-artifact-catalog-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: workspace, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        if let workspace {
            try? FileManager.default.removeItem(at: workspace)
        }
        workspace = nil
    }

    func testAbsolutePathRemapsLogicalArtifactsOntoChatScope() {
        let logical = "artifacts/wetter-heidelberg/index.html"
        let expected = ChatDeliverablePolicy.standardizedAbsolutePath(
            artifactsRoot.appendingPathComponent("wetter-heidelberg/index.html").path
        )
        XCTAssertEqual(
            ChatDeliverablePolicy.absolutePath(
                logical,
                workspaceRoot: workspace.path,
                sessionId: sessionId
            ),
            expected
        )
    }

    func testCatalogListsChatScopedHtmlFromLogicalToolPath() throws {
        let relative = "wetter-heidelberg/index.html"
        let diskURL = try writeScopedArtifact(relative: relative, contents: "<html>hi</html>")

        let state = makeState(
            messages: [
                makeMessage(
                    id: "tool-1",
                    order: 1,
                    role: .tool,
                    text: "[✓] Artifact ready → artifacts/wetter-heidelberg/index.html",
                    toolName: "create_dashboard_artifact",
                    written: ["artifacts/wetter-heidelberg/index.html"]
                )
            ]
        )

        let generated = ArtifactCatalog.collect(from: state, listing: nil).created
        XCTAssertEqual(generated.map(\.path), [diskURL.path])
        XCTAssertEqual(generated.first?.kind, .html)
        XCTAssertEqual(generated.first?.ref, "artifacts/wetter-heidelberg/index.html")
        XCTAssertEqual(generated.first?.sourceMessageId, "tool-1")

        let cards = ChatCreatedFileScan.cards(
            for: [TurnDeliverableFile(path: "artifacts/\(relative)", displayName: "index.html", kind: "html")],
            workspaceRoot: workspace.path,
            sessionId: sessionId
        )
        XCTAssertEqual(cards.map(\.path), generated.map(\.path))
        let gone = ChatCreatedFileScan.cards(
            for: [TurnDeliverableFile(path: "artifacts/removed/index.html", displayName: "index.html", kind: "html")],
            workspaceRoot: workspace.path,
            sessionId: sessionId
        )
        XCTAssertTrue(gone.isEmpty, "a file that is gone has no card")
    }

    func testCardsPlaceWorkingFolderFilesTheRuntimeListed() throws {
        // A working folder outside every artifact root (Chat-Cowork Phase 7).
        let folder = workspace.appendingPathComponent("Mein Projekt", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let report = folder.appendingPathComponent("Kostenbericht (2).docx")
        try Data("docx".utf8).write(to: report)
        let cards = ChatCreatedFileScan.cards(
            for: [TurnDeliverableFile(path: report.path, displayName: "Kostenbericht (2).docx", kind: "document")],
            workspaceRoot: workspace.path,
            sessionId: sessionId
        )
        XCTAssertEqual(cards.map(\.displayName), ["Kostenbericht (2).docx"])
        XCTAssertEqual(cards.first?.kindLabel, "Document")
        XCTAssertEqual(cards.first?.iconName, "doc.text")
    }

    func testWrittenFilesOfARowAreListedBeforeTheListingNamesThem() throws {
        let diskURL = try writeScopedArtifact(relative: "board/index.html", contents: "<html>board</html>")
        let tool = makeMessage(
            id: "tool-2", order: 1, role: .tool, text: "Artifact ready", toolName: "create_artifact",
            written: ["artifacts/board/index.html"]
        )

        let generated = ArtifactCatalog.collect(from: makeState(messages: [tool]), listing: nil).created
        XCTAssertEqual(generated.map(\.path), [diskURL.path])
    }

    func testListingAndTranscriptMergeIntoOneEntryAcrossTheVarPrivatePrefix() throws {
        let diskURL = try writeScopedArtifact(relative: "ga/index.html", contents: "<html>ga</html>")
        // Node reports paths without resolving `/var` → `/private/var`; the
        // transcript names the logical ref. Both must land on one tile.
        let walked = try XCTUnwrap(
            FileManager.default.contentsOfDirectory(at: diskURL.deletingLastPathComponent(), includingPropertiesForKeys: nil)
                .first { $0.lastPathComponent == "index.html" }
        ).path
        let tool = makeMessage(id: "tool-ga", order: 1, role: .tool, text: "Wrote", toolName: "workspace_write", written: ["artifacts/ga/index.html"])
        let listing = makeListing([entry("artifacts/ga/index.html", absolute: walked)])

        let catalog = ArtifactCatalog.collect(from: makeState(messages: [tool]), listing: listing)
        XCTAssertEqual(catalog.created.map(\.path), [diskURL.path])
        XCTAssertEqual(catalog.created.first?.source, "workspace_write")
        XCTAssertEqual(catalog.created.first?.ref, "artifacts/ga/index.html")
    }

    func testListingAddsSkillOutputUploadsAndFilesKeptByOtherChats() throws {
        let report = try writeScopedArtifact(relative: "report/index.html", contents: "<html>r</html>")
        let deck = try writeFile(sessionRoot.appendingPathComponent("skill_output/deck.html"))
        let upload = try writeFile(sessionRoot.appendingPathComponent("uploads/brief.pdf"))
        let shared = try writeFile(workspace.appendingPathComponent("library/budget/budget.xlsx"))
        let tool = makeMessage(id: "tool-r", order: 1, role: .tool, text: "Artifact ready", toolName: "create_dashboard_artifact", written: ["artifacts/report/index.html"])
        let listing = makeListing([
            entry("artifacts/report/index.html", absolute: report.path, promoted: true),
            entry("skill_output/deck.html", absolute: deck.path),
            entry("uploads/brief.pdf", absolute: upload.path),
            entry("library/budget/budget.xlsx", absolute: shared.path, area: .library)
        ])

        let catalog = ArtifactCatalog.collect(from: makeState(messages: [tool]), listing: listing)
        XCTAssertEqual(catalog.created.map(\.path), [report.path])
        XCTAssertEqual(catalog.created.first?.source, "create_dashboard_artifact")
        XCTAssertEqual(catalog.created.first?.sourceMessageId, "tool-r")
        XCTAssertEqual(catalog.skillOutput.map(\.path), [deck.path])
        XCTAssertEqual(catalog.uploaded.map(\.path), [upload.path])
        XCTAssertEqual(catalog.uploaded.first?.origin, .uploaded)
        XCTAssertEqual(catalog.otherKept.map(\.path), [shared.path])
        XCTAssertEqual(catalog.otherKept.first?.keptUnit, "library/budget")
        XCTAssertEqual(catalog.chatFiles.count, 3)
        XCTAssertEqual(catalog.canvasFiles.map(\.path), [report.path, deck.path, upload.path, shared.path])
    }

    func testAFileThisChatKeptStaysInItsGroupAndEarlierMessagesStillFindIt() throws {
        let kept = try writeFile(workspace.appendingPathComponent("library/report/index.html"))
        let keptDeck = try writeFile(workspace.appendingPathComponent("library/deck/deck.html"))
        let old = sessionRoot.appendingPathComponent("artifacts/report/index.html").path
        let tool = makeMessage(id: "tool-k", order: 1, role: .tool, text: "Wrote", toolName: "workspace_write", written: ["artifacts/report/index.html"])
        let listing = makeListing([
            entry("library/report/index.html", absolute: kept.path, area: .library, promoted: true, keptBy: sessionId, keptFrom: "artifacts/report/index.html"),
            entry("library/deck/deck.html", absolute: keptDeck.path, area: .library, promoted: true, keptBy: sessionId, keptFrom: "skill_output/deck.html")
        ])

        XCTAssertEqual(listing.keptRedirects[ChatDeliverablePolicy.standardizedAbsolutePath(old)], kept.path)
        let catalog = ArtifactCatalog.collect(from: makeState(messages: [tool]), listing: listing)
        XCTAssertEqual(catalog.created.map(\.path), [kept.path])
        XCTAssertEqual(catalog.skillOutput.map(\.path), [keptDeck.path])
        XCTAssertTrue(catalog.otherKept.isEmpty)
        XCTAssertEqual(catalog.keptByChat.count, 2)
        XCTAssertEqual(catalog.created.first?.isKept, true)
        XCTAssertEqual(catalog.created.first?.keptBySessionId, sessionId)
        XCTAssertEqual(catalog.created.first?.keptFrom, "artifacts/report/index.html")
        // The transcript's old path never adds a second row.
        XCTAssertEqual(catalog.chatFiles.count, 2)
    }

    func testAnotherChatsKeptFileIsTheProjectsNotThisChats() throws {
        let theirs = try writeFile(workspace.appendingPathComponent("library/plan/plan.html"))
        let listing = makeListing([
            entry("library/plan/plan.html", absolute: theirs.path, area: .library, promoted: true, keptBy: "session-other")
        ])
        let catalog = ArtifactCatalog.collect(from: makeState(messages: []), listing: listing)
        XCTAssertTrue(catalog.chatFiles.isEmpty)
        XCTAssertEqual(catalog.otherKept.map(\.path), [theirs.path])
        XCTAssertTrue(catalog.keptByChat.isEmpty)
    }

    func testCardsOfEarlierTurnsFollowAKeptFile() throws {
        let kept = try writeFile(workspace.appendingPathComponent("library/report/index.html"))
        let oldAbsolute = sessionRoot.appendingPathComponent("artifacts/report/index.html").path
        let listed = [TurnDeliverableFile(path: "artifacts/report/index.html", displayName: "index.html", kind: "html")]
        let redirects = [ChatDeliverablePolicy.standardizedAbsolutePath(oldAbsolute): kept.path]

        let without = ChatCreatedFileScan.cards(for: listed, workspaceRoot: workspace.path, sessionId: sessionId)
        XCTAssertEqual(without.count, 0)
        let mapped = ChatCreatedFileScan.cards(
            for: listed, workspaceRoot: workspace.path, sessionId: sessionId, keptRedirects: redirects
        )
        XCTAssertEqual(mapped.map(\.path), [kept.path])
    }

    func testTurnPresentationDecodesTheRuntimesDeliverableList() throws {
        let json = #"{"turnId":"t1","steps":[],"startedAt":1,"deliverableFiles":[{"path":"artifacts/plan.pptx","displayName":"plan.pptx","kind":"presentation"}]}"#
        let turn = try JSONDecoder().decode(LiveTurnPresentation.self, from: Data(json.utf8))
        XCTAssertEqual(turn.deliverableFiles, [TurnDeliverableFile(path: "artifacts/plan.pptx", displayName: "plan.pptx", kind: "presentation")])
        XCTAssertEqual(ChatDeliverablePolicy.kindLabel(forKind: "presentation"), "Presentation")
    }

    func testAListingOfAnotherSessionNeverMerges() throws {
        let deck = try writeFile(sessionRoot.appendingPathComponent("skill_output/deck.html"))
        var listing = makeListing([entry("skill_output/deck.html", absolute: deck.path)])
        listing = ChatFilesListing(sessionId: "session-other", sessionRoot: listing.sessionRoot, libraryRoot: listing.libraryRoot, entries: listing.entries)
        XCTAssertEqual(ArtifactCatalog.collect(from: makeState(messages: []), listing: listing), .empty)
    }

    func testWrittenPathsOutsideThisChatAreNotThisChats() throws {
        let other = try writeFile(workspace.appendingPathComponent("chats/session-other/artifacts/leak/index.html"))
        let leftover = try writeFile(workspace.appendingPathComponent("artifacts/shared.html"))
        let legacyUpload = try writeFile(workspace.appendingPathComponent("uploads/old-chat/scan.png"))
        let user = makeMessage(id: "user-1", order: 1, role: .user, text: "look", attachmentPaths: [legacyUpload.path])
        let tool = makeMessage(
            id: "tool-x", order: 2, role: .tool, text: "Wrote", toolName: "workspace_write",
            written: [other.path, leftover.path]
        )

        let catalog = ArtifactCatalog.collect(from: makeState(messages: [user, tool]), listing: nil)
        XCTAssertTrue(catalog.created.isEmpty)
        XCTAssertEqual(
            catalog.uploaded.map { ChatDeliverablePolicy.standardizedAbsolutePath($0.path) },
            [ChatDeliverablePolicy.standardizedAbsolutePath(legacyUpload.path)]
        )
    }

    func testListedFilesAreGroupedByTheRuntimesCategory() throws {
        let file = try writeFile(sessionRoot.appendingPathComponent("artifacts/notes.md"))
        let listing = makeListing([entry("artifacts/notes.md", absolute: file.path, category: .skill)])
        let catalog = ArtifactCatalog.collect(from: makeState(messages: []), listing: listing)
        XCTAssertEqual(catalog.skillOutput.map(\.path), [file.path])
        XCTAssertTrue(catalog.created.isEmpty)
    }

    func testCatalogIgnoresWorkspaceFilesOutsideArtifactRoots() throws {
        let decoy = workspace.appendingPathComponent("index.html")
        try "<html>nope</html>".write(to: decoy, atomically: true, encoding: .utf8)

        // Relative paths resolve in the chat's folder: a project-root file is not this chat's.
        let catalog = ArtifactCatalog.collect(
            from: makeState(messages: [
                makeMessage(id: "tool-3", order: 1, role: .tool, text: "Wrote", toolName: "workspace_create", written: ["index.html"])
            ]),
            listing: nil
        )
        XCTAssertEqual(catalog, .empty)
    }

    // MARK: - Helpers

    private var sessionRoot: URL {
        workspace.appendingPathComponent("chats/\(sessionId)", isDirectory: true)
    }

    private var artifactsRoot: URL {
        sessionRoot.appendingPathComponent("artifacts", isDirectory: true)
    }

    @discardableResult
    private func writeFile(_ url: URL) throws -> URL {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("x".utf8).write(to: url)
        return URL(fileURLWithPath: ChatDeliverablePolicy.standardizedAbsolutePath(url.path))
    }

    private func entry(
        _ ref: String,
        absolute: String,
        area: ChatFileEntry.Area = .session,
        promoted: Bool = false,
        keptBy: String? = nil,
        keptFrom: String? = nil,
        category: ChatFileEntry.Category? = nil
    ) -> ChatFileEntry {
        ChatFileEntry(
            path: ref, area: area, absolutePath: absolute, size: 1, modifiedAt: 1,
            promoted: promoted, sourceSessionId: keptBy, keptFrom: keptFrom,
            category: category ?? Self.category(ref, keptBy: keptBy, keptFrom: keptFrom, sessionId: sessionId)
        )
    }

    /// The category the runtime sends for these invented refs.
    private static func category(
        _ ref: String, keptBy: String?, keptFrom: String?, sessionId: String
    ) -> ChatFileEntry.Category {
        if ref.hasPrefix("library/") {
            guard keptBy == sessionId else { return .library }
            return keptFrom?.hasPrefix("skill_output/") == true ? .skill : .created
        }
        if ref.hasPrefix("uploads/") { return .uploaded }
        return ref.hasPrefix("skill_output/") ? .skill : .created
    }

    private func makeListing(_ entries: [ChatFileEntry]) -> ChatFilesListing {
        ChatFilesListing(
            sessionId: sessionId,
            sessionRoot: sessionRoot.path,
            libraryRoot: workspace.appendingPathComponent("library").path,
            entries: entries
        )
    }

    @discardableResult
    private func writeScopedArtifact(relative: String, contents: String) throws -> URL {
        let url = artifactsRoot.appendingPathComponent(relative)
        try FileManager.default.createDirectory(
            at: url.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try contents.write(to: url, atomically: true, encoding: .utf8)
        return URL(fileURLWithPath: ChatDeliverablePolicy.standardizedAbsolutePath(url.path))
    }

    private func makeMessage(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        toolName: String? = nil,
        attachmentPaths: [String]? = nil,
        written: [String]? = nil
    ) -> StoreMessage {
        var message = StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: Double(order),
            agentId: nil,
            toolName: toolName,
            toolCallId: toolName == nil ? nil : "call-\(id)",
            toolCalls: nil,
            attachmentPaths: attachmentPaths,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
        if let written {
            var presentation = MessagePresentation(
                kind: .tool, phase: .completed, title: "Wrote", subtitle: nil, summary: text,
                icon: .write, argsPreview: nil, targetPath: nil, command: nil, query: nil,
                startedAt: nil, completedAt: nil, thinkingDurationMs: nil
            )
            presentation.writtenFiles = written
            message.presentation = presentation
        }
        return message
    }

    private func makeState(messages: [StoreMessage]) -> AgentState {
        AgentState(
            messages: messages,
            attachments: [],
            activeModel: "m",
            providerHealth: .healthy,
            mcpConnected: 0,
            mcpTotal: 0,
            generating: false,
            generationPhase: nil,
            generationNotice: nil,
            activeSubAgents: [],
            todos: [],
            isPaused: false,
            sessionId: sessionId,
            streamingText: nil,
            streamingReasoning: nil,
            promptProgress: nil,
            tokensPerSecond: nil,
            completionTokens: 0,
            isLoading: false,
            currentView: "chat",
            contextTokens: 0,
            maxContextTokens: 32_000,
            activeTool: nil,
            availableModels: [],
            workspaceSummary: "",
            workspaceRoot: workspace.path,
            toolDiagnostics: nil,
            pendingPermission: nil,
            pendingUserInput: nil
        )
    }
}
