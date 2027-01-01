import XCTest
@testable import Mokun

@MainActor
final class ChatComposerSurfacePickersTests: XCTestCase {
    func testThinkingVariantsCarryTheLevelDesignsRunAt() throws {
        let json = #"{"controllable":true,"levels":[{"id":"low","label":"Low"},{"id":"high","label":"High"}],"defaultLevelId":"high","helpText":"","designLevelId":"low"}"#
        let caps = try JSONDecoder().decode(ChatThinkingCapabilities.self, from: Data(json.utf8))
        XCTAssertEqual(caps.designLevelId, "low")
        XCTAssertEqual(caps.defaultLevelId, "high")
    }

    func testBuildListsConfiguredServersEvenWhenDisconnected() {
        let configured = [
            McpServerInfo(
                name: "vibedrift",
                transport: "stdio",
                enabled: true,
                command: "npx",
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "global",
                bundled: false,
                surfaces: nil
            ),
            McpServerInfo(
                name: "browser",
                transport: "stdio",
                enabled: false,
                command: "npx",
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "global",
                bundled: true,
                surfaces: ["code", "chat"]
            )
        ]

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: nil,
            pinnedChatServers: ["vibedrift"],
            surfaceMode: .chat
        )

        XCTAssertEqual(entries.map(\.serverId), ["vibedrift"])
        XCTAssertEqual(entries.first?.isConnected, false)
        XCTAssertEqual(entries.first?.isConfigEnabled, true)
    }

    func testBuildHidesServersDisabledInSettingsEvenWhenPinned() {
        let configured = [
            McpServerInfo(
                name: "browser",
                transport: "stdio",
                enabled: false,
                command: "npx",
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "global",
                bundled: true,
                surfaces: ["code", "chat"]
            )
        ]

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: nil,
            pinnedChatServers: ["browser"],
            surfaceMode: .chat
        )

        XCTAssertTrue(entries.isEmpty)
    }

    func testBuildMarksConnectedServersFromDiagnostics() {
        let configured = [
            McpServerInfo(
                name: "github",
                transport: "stdio",
                enabled: true,
                command: nil,
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "project",
                bundled: nil,
                surfaces: nil
            )
        ]
        let diagnostics = ToolDiagnostics(
            profile: "chat",
            visibleToolNames: [],
            alwaysOnToolNames: [],
            mcpToolNames: ["mcp_github_search"],
            mcpServers: [McpToolServer(name: "github", toolCount: 3)],
            mcpConfiguredServerNames: ["github"],
            mcpConnectedServerNames: ["github"],
            mcpMissingServerNames: [],
            codeGraphVisible: false,
            codeGraphStatus: nil,
            mcpStatus: "ok",
            shellVisible: false,
            gitVisible: false,
            artifactToolsVisible: false,
            rerankedToolCount: 0,
            totalToolCount: 0,
            lazyMcpEnabled: true,
            taskEnabledMcpServerNames: ["github"],
            mcpServerCatalog: [
                McpServerCatalogEntry(
                    serverId: "github",
                    toolCount: 3,
                    loaded: true,
                    sampleToolNames: ["mcp_github_search"]
                )
            ],
            lastToolRerankReason: nil
        )

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: diagnostics,
            pinnedChatServers: [],
            surfaceMode: .chat
        )

        XCTAssertEqual(entries.count, 1)
        XCTAssertEqual(entries[0].serverId, "github")
        XCTAssertTrue(entries[0].isConnected)
        XCTAssertEqual(entries[0].toolCount, 3)
    }

    func testHidesCodeOnlyBundledServersInChat() {
        let configured = [
            McpServerInfo(
                name: "code-only",
                transport: "stdio",
                enabled: true,
                command: nil,
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "global",
                bundled: true,
                surfaces: ["code"]
            )
        ]

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: nil,
            pinnedChatServers: [],
            surfaceMode: .chat
        )
        XCTAssertTrue(entries.isEmpty)
    }

    func testShowsCodeOnlyBundledServersInCode() {
        let configured = [
            McpServerInfo(
                name: "code-only",
                transport: "stdio",
                enabled: true,
                command: nil,
                args: nil,
                url: nil,
                env: nil,
                headers: nil,
                timeoutMs: nil,
                scope: "global",
                bundled: true,
                surfaces: ["code"]
            )
        ]

        let entries = ChatComposerMcpCatalog.build(
            configured: configured,
            diagnostics: nil,
            pinnedChatServers: [],
            surfaceMode: .code
        )
        XCTAssertEqual(entries.map(\.serverId), ["code-only"])
    }

    private static let diagnosticsBaseJSON = """
        "profile": "chat", "visibleToolNames": [], "alwaysOnToolNames": [],
        "mcpToolNames": [], "mcpServers": [], "mcpConfiguredServerNames": [],
        "mcpConnectedServerNames": [], "mcpMissingServerNames": [],
        "codeGraphVisible": false, "shellVisible": true, "gitVisible": false,
        "artifactToolsVisible": true, "rerankedToolCount": 0, "totalToolCount": 3
        """

    func testToolDiagnosticsDecodesChatToolCatalog() throws {
        let json = """
        {\(Self.diagnosticsBaseJSON),
         "chatToolCatalog": [
           {"id": "web", "label": "Web", "summary": "Search the web and read pages.",
            "toolNames": ["web_search", "web_fetch"]},
           {"id": "future_group", "label": "Future"}
         ]}
        """
        let diagnostics = try JSONDecoder().decode(ToolDiagnostics.self, from: Data(json.utf8))
        let catalog = try XCTUnwrap(diagnostics.chatToolCatalog)
        XCTAssertEqual(catalog.map(\.id), ["web", "future_group"])
        XCTAssertEqual(catalog[0].label, "Web")
        XCTAssertEqual(catalog[0].toolNames, ["web_search", "web_fetch"])
        // Tolerant: missing summary / toolNames must not fail the state decode.
        XCTAssertEqual(catalog[1].summary, "")
        XCTAssertEqual(catalog[1].toolNames, [])
    }

    func testToolDiagnosticsWithoutCatalogDecodesAsNil() throws {
        let json = "{\(Self.diagnosticsBaseJSON)}"
        let diagnostics = try JSONDecoder().decode(ToolDiagnostics.self, from: Data(json.utf8))
        XCTAssertNil(diagnostics.chatToolCatalog)
    }

    func testDisplayNameHumanizesSlugs() {
        XCTAssertEqual(ChatComposerMcpCatalog.displayName(for: "github-mcp"), "Github MCP")
        XCTAssertEqual(ChatComposerMcpCatalog.displayName(for: "user_vibedrift"), "User Vibedrift")
    }

    func testModelDisplayNameStripsProviderPrefixAndWeightsExtension() {
        XCTAssertEqual(ComposerModelsPopover.displayName("openai/gpt-4.1"), "gpt-4.1")
        // A weights file names the model, not the file: the extension goes, the name stays.
        XCTAssertEqual(
            ComposerModelsPopover.displayName("Qwen2.5-35B-A3B-Q8_0.gguf"),
            "Qwen2.5-35B-A3B-Q8_0"
        )
        XCTAssertEqual(ComposerModelsPopover.displayName("local/model.safetensors"), "model")
        XCTAssertEqual(ComposerModelsPopover.displayName(".gguf"), ".gguf")
    }

    func testThinkingChipLabelNamesTheLevelOnly() {
        let levels = [ChatThinkingLevel(id: "on", label: "On")]
        XCTAssertEqual(
            ChatThinkingPickerChrome.chipLabel(mode: "on", levels: levels, controllable: true),
            "On"
        )
        XCTAssertEqual(
            ChatThinkingPickerChrome.chipLabel(mode: "auto", levels: [], controllable: true),
            "Auto"
        )
        XCTAssertEqual(
            ChatThinkingPickerChrome.chipLabel(mode: "high", levels: [], controllable: true),
            "Deep"
        )
        XCTAssertEqual(
            ChatThinkingPickerChrome.chipLabel(mode: "auto", levels: [], controllable: false),
            "Fixed"
        )
    }

    func testThinkingLevelsAreTheModelsOwnList() {
        let live = ChatThinkingCapabilities(
            controllable: true, levels: [ChatThinkingLevel(id: "low", label: "Low")], helpText: ""
        )
        XCTAssertEqual(ComposerThinkingLevels.available(live).map(\.id), ["low"])
        let fixed = ChatThinkingCapabilities(controllable: false, helpText: "")
        XCTAssertEqual(ComposerThinkingLevels.available(fixed), [])
    }

    func testPickerGroupsFollowTheRuntimeListAndKeepTheChatsOwnModel() {
        let choices = [
            WireModelChoice(provider: "alpha", providerLabel: "Alpha Cloud", model: "alpha-1"),
            WireModelChoice(provider: "beta", providerLabel: "Beta Local", model: "beta-1"),
            WireModelChoice(provider: "alpha", providerLabel: "Alpha Cloud", model: "alpha-2")
        ]
        let groups = [ProviderModelGroup].pickerGroups(
            choices: choices, settingsGroups: [], activeProvider: "alpha", activeModel: "alpha-2")
        XCTAssertEqual(groups.map(\.providerName), ["Alpha Cloud", "Beta Local"])
        XCTAssertEqual(groups[0].models.map(\.model), ["alpha-1", "alpha-2"])
        let own = [ProviderModelGroup].pickerGroups(
            choices: choices, settingsGroups: [], activeProvider: "gamma", activeModel: "gamma-1")
        XCTAssertEqual(own.first?.models.map(\.model), ["gamma-1"], "the chat's own provider leads")
    }

    func testPickerGroupsFallBackToSettingsOnAnOlderRuntime() {
        let settings = [ProviderModelGroup(
            providerId: "alpha", providerName: "Alpha", models: [EnabledProviderModel(provider: "alpha", model: "a-1")])]
        let groups = [ProviderModelGroup].pickerGroups(
            choices: nil, settingsGroups: settings, activeProvider: "alpha", activeModel: "a-2")
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups[0].models.map(\.model), ["a-1", "a-2"])
    }

    func testTheStartPageMarksAListedLevelElseTheModelsDefault() {
        let caps = ChatThinkingCapabilities(
            controllable: true,
            levels: [ChatThinkingLevel(id: "off", label: "Off"), ChatThinkingLevel(id: "on", label: "On")],
            defaultLevelId: "on", helpText: ""
        )
        XCTAssertEqual(ChatInputView.startPageThinkingMode("off", to: caps), "off")
        let mode = ChatInputView.startPageThinkingMode("max", to: caps)
        XCTAssertEqual(mode, "on")
        XCTAssertEqual(ChatThinkingPickerChrome.chipLabel(mode: mode, levels: caps.levels, controllable: true), "On")
    }

    func testModelChoiceFactsDecodeAndComposeTheRow() throws {
        let json = #"""
        [{"provider":"alpha","providerLabel":"Alpha","model":"loaded-model","displayName":"Loaded Model 7B",
          "contextTokens":16000,"hosting":"local","loaded":false},
         {"provider":"alpha","providerLabel":"Alpha","model":"plain-model"}]
        """#
        let choices = try JSONDecoder().decode([WireModelChoice].self, from: Data(json.utf8))
        XCTAssertNil(choices[1].displayName)
        let rich = ModelRowText(model: "loaded-model", choice: choices[0], locale: Locale(identifier: "en_US"))
        XCTAssertEqual(rich.title, "Loaded Model 7B")
        XCTAssertEqual(rich.idLine, "loaded-model")
        XCTAssertEqual(rich.factsLine, "16K context · Local · Not loaded")
        let plain = ModelRowText(model: "plain-model", choice: choices[1], locale: Locale(identifier: "en_US"))
        XCTAssertEqual(plain.title, "plain-model")
        XCTAssertNil(plain.idLine)
        XCTAssertNil(plain.factsLine)
        let hosted = WireModelChoice(provider: "a", providerLabel: "A", model: "m", contextTokens: 200_000, hosting: "hosted", loaded: true)
        XCTAssertEqual(ModelRowText(model: "m", choice: hosted, locale: Locale(identifier: "en_US")).factsLine, "200K context")
    }

    func testPickerListsTheChatsProviderFirstAndLoadedModelsBeforeIdleOnes() {
        func choice(_ provider: String, _ model: String, loaded: Bool? = nil) -> WireModelChoice {
            WireModelChoice(provider: provider, providerLabel: provider, model: model, loaded: loaded)
        }
        let groups = [ProviderModelGroup].pickerGroups(
            choices: [
                choice("local", "idle-a", loaded: false), choice("local", "ready-b", loaded: true),
                choice("local", "idle-c", loaded: false), choice("local", "ready-d", loaded: true),
                choice("cloud", "model-x"), choice("other", "model-y"),
            ],
            settingsGroups: [], activeProvider: "cloud", activeModel: "model-x")
        XCTAssertEqual(groups.map(\.providerId), ["cloud", "local", "other"])
        XCTAssertEqual(groups[1].models.map(\.model), ["ready-b", "ready-d", "idle-a", "idle-c"])
        let plain = [ProviderModelGroup].pickerGroups(
            choices: [choice("local", "m1"), choice("local", "m2")], settingsGroups: [], activeProvider: "local", activeModel: "m2")
        XCTAssertEqual(plain[0].models.map(\.model), ["m1", "m2"])
    }

    func testAFailureNoticeIsAnsweredOnlyByALaterAssistantMessage() {
        var facts = ChatSessionFacts()
        XCTAssertFalse(facts.answeredAfter(order: 3))
        facts.lastAssistantOrder = 2
        XCTAssertFalse(facts.answeredAfter(order: 3))
        facts.lastAssistantOrder = 5
        XCTAssertTrue(facts.answeredAfter(order: 3))
    }

    func testContextCountFollowsTheLanguageGivenNotTheRegion() {
        XCTAssertEqual(ComposerContextPopover.compactNumber(8192, locale: Locale(identifier: "en")), "8.19K")
        XCTAssertNotEqual(ComposerContextPopover.compactNumber(8192, locale: Locale(identifier: "de")), "8.19K")
        XCTAssertFalse(ComposerContextPopover.displayLocale().identifier.contains("_"), "no system region in the app's number locale")
    }

    func testAWorktreeStartNamesWhatStaysBehind() {
        let clean = ComposerWorkplaceMenu.worktreeHelp(uncommittedFiles: 0)
        let dirty = ComposerWorkplaceMenu.worktreeHelp(uncommittedFiles: 3)
        XCTAssertFalse(clean.contains("0"))
        XCTAssertTrue(dirty.contains("3"))
        XCTAssertNotEqual(clean, dirty)
    }

    func testArrowKeysStepThroughTheListAndStopAtItsEnds() {
        let ids = ["a", "b", "c"]
        XCTAssertEqual(ComposerModelsPopover.step(1, from: "a", in: ids), "b")
        XCTAssertEqual(ComposerModelsPopover.step(-1, from: "a", in: ids), "a")
        XCTAssertEqual(ComposerModelsPopover.step(1, from: "c", in: ids), "c")
        XCTAssertEqual(ComposerModelsPopover.step(1, from: "gone", in: ids), "a")
        XCTAssertNil(ComposerModelsPopover.step(1, from: nil, in: []))
    }
}
