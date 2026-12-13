import XCTest
@testable import Mokun

@MainActor
final class ComposerIndexAndCatalogTests: XCTestCase {
    func testDeletingTheTrailingHashClosesAutocompleteWithoutTrapping() {
        let model = ChatInputViewModel()
        model.allWorkspaceFiles = [FileSuggestion(id: "a", path: "src/a.swift", isDirectory: false)]
        model.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 6))
        XCTAssertTrue(model.showAutocomplete)
        XCTAssertEqual(model.hashUtf16Offset, 5)

        model.handleTextChange("look ")

        XCTAssertFalse(model.showAutocomplete)
    }

    func testHashAtTheEndOfTheDraftKeepsAutocompleteOpenWithEmptyQuery() {
        let model = ChatInputViewModel()
        model.allWorkspaceFiles = [FileSuggestion(id: "a", path: "src/a.swift", isDirectory: false)]
        model.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 6))

        model.handleTextChange("look #")

        XCTAssertTrue(model.showAutocomplete)
        XCTAssertEqual(model.autocompleteQuery, "")
    }

    func testAcceptingASuggestionAfterTheDraftShrankDismissesInsteadOfTrapping() {
        let model = ChatInputViewModel()
        model.hashUtf16Offset = 5
        model.showAutocomplete = true
        model.inputText = "look "

        model.acceptSuggestion(FileSuggestion(id: "a", path: "src/a.swift", isDirectory: false))

        XCTAssertFalse(model.showAutocomplete)
        XCTAssertEqual(model.inputText, "look ")
    }

    func testCatalogToleratesDuplicateServerNamesInRuntimeDiagnostics() throws {
        let json = """
        {"profile":"code","visibleToolNames":[],"alwaysOnToolNames":[],"mcpToolNames":[],
         "mcpServers":[{"name":"docs","toolCount":3},{"name":"docs","toolCount":9}],
         "mcpConfiguredServerNames":["docs"],"mcpConnectedServerNames":["docs"],"mcpMissingServerNames":[],
         "codeGraphVisible":false,"shellVisible":true,"gitVisible":true,"artifactToolsVisible":false,
         "rerankedToolCount":0,"totalToolCount":0,
         "mcpServerCatalog":[{"serverId":"docs","toolCount":4,"loaded":true,"sampleToolNames":[]},
                             {"serverId":"docs","toolCount":7,"loaded":false,"sampleToolNames":[]}]}
        """
        let diagnostics = try JSONDecoder().decode(ToolDiagnostics.self, from: Data(json.utf8))
        let configured = [
            McpServerInfo(
                name: "docs", transport: "stdio", enabled: true, command: "npx", args: nil, url: nil,
                env: nil, headers: nil, timeoutMs: nil, scope: "global", bundled: false, surfaces: nil
            )
        ]

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: diagnostics,
            pinnedChatServers: [],
            surfaceMode: .code
        )

        XCTAssertEqual(entries.map(\.serverId), ["docs"])
        XCTAssertEqual(entries.first?.toolCount, 4)
    }

    func testSlashListFollowsTheSectionOrderOnScreen() {
        func command(_ id: String, _ category: String) -> ComposerSlashCommand {
            ComposerSlashCommand(id: id, label: id, category: category, detail: "")
        }
        let commands = [command("fix", "Code"), command("deck", "Create"), command("scan", "Analyze"), command("zed", "Misc"), command("notes", "Skill")]

        let empty = ComposerSlashCommand.filtered(commands, by: "")
        let searched = ComposerSlashCommand.filtered(commands, by: "s")

        XCTAssertEqual(empty.map(\.category), ["Skill", "Create", "Analyze", "Code", "Misc"])
        XCTAssertEqual(searched.map(\.category), ComposerSlashCommand.groupedForDisplay(searched).map(\.category))
    }

    func testDraftStaysWithItsChatAcrossSwitches() {
        let model = ChatInputViewModel()
        model.inputText = "first idea"

        model.switchDraft(from: nil, to: "chat-a")
        XCTAssertEqual(model.inputText, "first idea")

        model.switchDraft(from: "chat-a", to: "chat-b")
        XCTAssertEqual(model.inputText, "")
        model.inputText = "other"

        model.switchDraft(from: "chat-b", to: "chat-a")
        XCTAssertEqual(model.inputText, "first idea")
    }

    func testConfirmedChipsStayWithTheirChatAndRunningUploadsAreDropped() {
        let model = ChatInputViewModel()
        var confirmed = PendingAttachment(sourcePath: "/tmp/a.txt", thumbnail: nil, label: "a.txt", kind: .document)
        confirmed.ipcId = "att-1"
        let uploading = PendingAttachment(sourcePath: "/tmp/b.txt", thumbnail: nil, label: "b.txt", kind: .document)

        let toB = model.switchAttachments([confirmed, uploading], from: "chat-a", to: "chat-b")
        XCTAssertTrue(toB.shown.isEmpty)
        XCTAssertEqual(toB.dropped.map(\.label), ["b.txt"])

        let back = model.switchAttachments([], from: "chat-b", to: "chat-a")
        XCTAssertEqual(back.shown.map(\.label), ["a.txt"])

        let named = model.switchAttachments(back.shown, from: nil, to: "chat-c")
        XCTAssertEqual(named.shown.map(\.label), ["a.txt"])
        XCTAssertTrue(named.dropped.isEmpty)
    }
}
