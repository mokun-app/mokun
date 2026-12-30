import AppKit
import XCTest
@testable import Mokun

@MainActor
final class ComposerIndexAndCatalogTests: XCTestCase {
    func testDeletingTheTrailingHashClosesAutocompleteWithoutTrapping() {
        let model = ChatInputViewModel()
        model.handleAutocompleteEvent(.hashTyped(cursorUtf16Offset: 6))
        XCTAssertTrue(model.showAutocomplete)
        XCTAssertEqual(model.hashUtf16Offset, 5)

        model.handleTextChange("look ")

        XCTAssertFalse(model.showAutocomplete)
    }

    func testHashAtTheEndOfTheDraftKeepsAutocompleteOpenWithEmptyQuery() {
        let model = ChatInputViewModel()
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
        XCTAssertEqual(ComposerSlashCommand.sections(of: empty).map(\.category), ["Skill", "Create", "Analyze", "Code", nil])
        XCTAssertEqual(searched.first?.id, "scan", "a name that starts with the query leads")
    }

    func testATypedCommandLeadsASkillThatOnlyMentionsTheWord() {
        let commands = [
            ComposerSlashCommand(id: "poster", label: "poster", category: "Skill", detail: "Not for a commit message."),
            ComposerSlashCommand(id: "commit-notes", label: "commit-notes", category: "Skill", detail: ""),
            ComposerSlashCommand(id: "compact", label: "Compact", category: "Session", detail: ""),
            ComposerSlashCommand(id: "commit", label: "Commit", category: "Code", detail: "")
        ]

        let typed = ComposerSlashCommand.filtered(commands, by: "commit")

        XCTAssertEqual(typed.map(\.id), ["commit", "commit-notes", "poster"])
        XCTAssertEqual(ComposerSlashCommand.sections(of: typed).map(\.category), ["Code", "Skill"])
        XCTAssertEqual(ComposerSlashCommand.filtered(commands, by: "co").map(\.id), ["commit-notes", "poster", "commit", "compact"])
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

    /// Client half of `contracts/composer-command-icons.json`: one built-in command per key, plus the
    /// keys the runtime gives rows by where they come from.
    func testTheStartListAndGlyphTableCoverTheRuntimesIconKeys() throws {
        struct Contract: Decodable {
            let fallback: String
            let icons: [String]
        }
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let contract = try JSONDecoder().decode(
            Contract.self, from: Data(contentsOf: root.appendingPathComponent("contracts/composer-command-icons.json")))
        let bySource: Set<String> = ["skill", "command", "connection"]

        XCTAssertEqual(Set(ComposerSlashCommand.symbols.keys), Set(contract.icons))
        XCTAssertEqual(
            ComposerSlashCommand.all.map(\.iconKey).sorted(), contract.icons.filter { !bySource.contains($0) }.sorted())
        XCTAssertEqual(Set(ComposerSlashCommand.all.map(\.id)).count, ComposerSlashCommand.all.count)
        for (key, symbol) in ComposerSlashCommand.symbols {
            XCTAssertNotNil(NSImage(systemSymbolName: symbol, accessibilityDescription: nil), key)
        }
        XCTAssertEqual(contract.fallback, "command")
    }

    func testACatalogRowShowsTheRuntimesWordsAndItsGlyph() throws {
        let json = #"""
        [{"id":"plan","label":"Planen","detail":"Schritte und Risiken","category":"Analyze","iconKey":"plan","source":"builtin",
          "surfaces":["chat","code"]},
         {"id":"later","label":"Later","category":"Skill","iconKey":"something-new","source":"skill"}]
        """#
        let rows = try JSONDecoder().decode([ComposerSlashCommand].self, from: Data(json.utf8))

        XCTAssertEqual(rows.map(\.icon), ["list.bullet.clipboard", "command"])
        XCTAssertEqual(rows[0].helpText, "/plan · Planen — Schritte und Risiken")
        let stub = try XCTUnwrap(ComposerSlashCommand.all.first { $0.id == "plan" })
        XCTAssertEqual(stub.helpText, "/plan")
    }
}
