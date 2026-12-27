import AppKit
import SwiftUI
import XCTest
@testable import Mokun

final class ProviderSourceListTests: XCTestCase {
    private func info(_ id: String, name: String, isLocal: Bool = false, signIn: String? = nil) -> ProviderInfo {
        ProviderInfo(
            id: id, name: name, description: "", isLocal: isLocal, requiresApiKey: !isLocal, defaultBaseUrl: "", docsUrl: nil,
            isActive: false, keyedCredentials: true, baseUrlChoices: nil, signIn: signIn, credentialFields: nil, providerNotice: nil
        )
    }

    /// `slot:` fields are not settings names, so forgetting a custom slot must not blank them by name.
    func testCustomSlotRowsTakeNoDeclaredFields() {
        let fields = [ProviderFieldSpec(kind: "baseUrl", setting: "slot:custom:baseUrl", placeholder: "")]
        for id in ["custom", "custom:box"] {
            var row = info(id, name: "Box")
            row.credentialFields = fields
            XCTAssertTrue(ProviderDef(info: row).credentialFields.isEmpty, id)
        }
        var other = info("azure", name: "Azure")
        other.credentialFields = fields
        XCTAssertEqual(ProviderDef(info: other).credentialFields, fields)
    }

    private func connected(_ id: String, kind: ConnectedProviderRow.Kind = .apiKey, count: Int = 2, credential: ConnectedProviderRow.Credential = .ok, live: Bool = false) -> ConnectedProviderRow {
        ConnectedProviderRow(provider: id, label: id.capitalized, kind: kind, enabledModelCount: count, credential: credential, isLive: live)
    }

    private func rows(_ connected: [ConnectedProviderRow], pending: [String] = [], catalog: [ProviderInfo] = []) -> [ProviderSourceRow] {
        ProviderSourceRows.rows(connected: connected, pending: pending, settings: nil, catalog: catalog, status: [])
    }

    func testRuntimeOrderIsKeptAndLiveDoesNotJumpToTheTop() {
        let list = rows([connected("zeta"), connected("alpha", live: true), connected("mid")])
        XCTAssertEqual(list.map(\.id), ["zeta", "alpha", "mid"])
        XCTAssertEqual(list.filter(\.isLive).map(\.id), ["alpha"])
    }

    func testPendingProviderIsAppendedUntilTheRuntimeListsIt() {
        XCTAssertEqual(rows([connected("a")], pending: ["openai"], catalog: [info("openai", name: "OpenAI")]).map(\.id), ["a", "openai"])
        let listed = rows([connected("a"), connected("openai")], pending: ["openai"])
        XCTAssertEqual(listed.map(\.id), ["a", "openai"])
        XCTAssertEqual(listed.last?.modelCount, 2, "the runtime's row wins over the pending one")
    }

    func testPendingKeyProviderNeedsAKey() {
        let row = rows([connected("a")], pending: ["openai"], catalog: [info("openai", name: "OpenAI")]).last
        XCTAssertEqual(row?.credential, .missing)
        XCTAssertEqual(ProviderStatusText.trailing(try XCTUnwrap(row))?.text, "Key missing")
    }

    func testTrailingStatusFollowsTheRulesOfTheSourceList() throws {
        func source(_ row: ConnectedProviderRow, state: ProviderCatalogStatusRow.State? = nil) -> ProviderSourceRow {
            let catalog = state.map {
                ProviderCatalogStatusRow(provider: row.provider, isDefault: false, state: $0, modelCount: 3, catalogFetchedAt: nil, lastCheckedAt: nil, lastError: nil, nextRetryAt: nil)
            }
            return ProviderSourceRows.rows(connected: [row], pending: [], settings: nil, catalog: [], status: catalog.map { [$0] } ?? []).first!
        }
        XCTAssertNil(ProviderStatusText.trailing(source(connected("a", count: 6))))
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", count: 0))), ProviderStatusLine(text: "Choose models", tone: .accent))
        XCTAssertNil(ProviderStatusText.trailing(source(connected(LocalEngineChoices.providerId, count: 0))), "the own engine shows its plain count")
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", count: 1, credential: .rejected))), ProviderStatusLine(text: "Key rejected", tone: .danger))
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", credential: .expired)))?.text, "Sign-in expired")
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", credential: .missing)))?.tone, .warning)
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", kind: .plan, credential: .missing)))?.text, "Sign-in needed")
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", kind: .custom, count: 4), state: .unreachable)), ProviderStatusLine(text: "Offline", tone: .danger))
        XCTAssertEqual(ProviderStatusText.trailing(source(connected("a", count: 0), state: .unreachable))?.text, "Offline", "offline outranks choose models")
        let rejectedAndDown = source(connected("a", count: 1, credential: .rejected), state: .unreachable)
        XCTAssertEqual(ProviderStatusText.trailing(rejectedAndDown)?.text, "Key rejected", "a credential problem outranks a reachability one")
        XCTAssertFalse(ProviderStatusText.isOffline(rejectedAndDown))
        XCTAssertNil(ProviderStatusText.trailing(source(connected("a"), state: .stale)), "stale shows the count")
        XCTAssertNil(ProviderStatusText.trailing(source(connected("a"), state: .unchecked)))
    }

    func testSpokenLabelNamesTheStatusOrTheCountAndNeverInUse() {
        let ok = rows([connected("alpha", count: 5, live: true)])[0]
        XCTAssertEqual(ProviderStatusText.spoken(ok), "Alpha, 5 models")
        let rejected = rows([connected("beta", credential: .rejected)])[0]
        XCTAssertEqual(ProviderStatusText.spoken(rejected), "Beta, Key rejected")
    }

    func testGroupsListSelfHostedFirstAndKeepRuntimeOrder() {
        let list = rows([
            ConnectedProviderRow(provider: "z", label: "Z", kind: .apiKey, enabledModelCount: 1, credential: .ok, isLive: false),
            ConnectedProviderRow(provider: "y", label: "Y", kind: .custom, enabledModelCount: 1, credential: .notRequired, isLive: false, selfHosted: true),
            ConnectedProviderRow(provider: "x", label: "X", kind: .apiKey, enabledModelCount: 1, credential: .ok, isLive: false),
            ConnectedProviderRow(provider: "w", label: "W", kind: .local, enabledModelCount: 1, credential: .notRequired, isLive: false, selfHosted: true)
        ])
        let groups = ProviderSourceRows.groups(list)
        XCTAssertEqual(groups.map(\.title), ["Self-hosted", "Cloud"])
        XCTAssertEqual(groups.map { $0.rows.map(\.id) }, [["y", "w"], ["z", "x"]])
        XCTAssertEqual(ProviderSourceRows.groups(Array(list.filter { !$0.selfHosted })).map(\.title), ["Cloud"], "an empty group has no header")
    }

    func testSelfHostedDecodesAndAMissingKeyReadsAsCloud() throws {
        let with = #"{"provider":"x","label":"X","kind":"custom","enabledModelCount":1,"credential":"ok","isLive":false,"selfHosted":true}"#
        let without = #"{"provider":"x","label":"X","kind":"custom","enabledModelCount":1,"credential":"ok","isLive":false}"#
        XCTAssertTrue(try JSONDecoder().decode(ConnectedProviderRow.self, from: Data(with.utf8)).selfHosted)
        XCTAssertFalse(try JSONDecoder().decode(ConnectedProviderRow.self, from: Data(without.utf8)).selfHosted)
    }

    func testUnknownWireValuesReadAsTheSafeDefault() throws {
        let json = #"{"provider":"x","label":"X","kind":"someday","enabledModelCount":1,"credential":"maybe","isLive":false}"#
        let row = try JSONDecoder().decode(ConnectedProviderRow.self, from: Data(json.utf8))
        XCTAssertEqual(row.kind, .apiKey)
        XCTAssertEqual(row.credential, .ok)
    }

    func testSuccessorIsTheFirstUsableChoiceThatIsNotLeaving() {
        func choice(_ provider: String, _ model: String, paused: String? = nil) -> WireModelChoice {
            WireModelChoice(provider: provider, providerLabel: provider.uppercased(), model: model, paused: paused)
        }
        let choices = [choice("a", "m1"), choice("b", "paused", paused: "needsKey"), choice("c", "m3")]
        let pick = ModelSuccessor.next(choices: choices, settings: nil) { provider, model in provider == "a" && model == "m1" }
        XCTAssertEqual(pick?.provider, "c")
        XCTAssertEqual(pick?.providerLabel, "C")
        XCTAssertNil(ModelSuccessor.next(choices: [choice("a", "m1")], settings: nil) { _, _ in true })
        let wholeProvider = ModelSuccessor.next(choices: choices, settings: nil) { provider, _ in provider == "a" || provider == "c" }
        XCTAssertNil(wholeProvider, "the only other choice is paused")
    }

    func testFieldValidationNamesTheProblemAndAcceptsEmpty() {
        XCTAssertNil(ProviderFieldValidation.error(kind: "baseUrl", value: ""))
        XCTAssertNil(ProviderFieldValidation.error(kind: "baseUrl", value: "http://127.0.0.1:8080/v1"))
        XCTAssertNotNil(ProviderFieldValidation.error(kind: "baseUrl", value: "127.0.0.1:8080"))
        XCTAssertNotNil(ProviderFieldValidation.error(kind: "endpoint", value: "https://host:70000/v1"))
        XCTAssertNotNil(ProviderFieldValidation.error(kind: "apiKey", value: "sk abc"))
        XCTAssertNil(ProviderFieldValidation.error(kind: "apiKey", value: "sk-abc"))
        XCTAssertNil(ProviderFieldValidation.error(kind: "deployments", value: "a=b, c"))
    }

    func testModelListPutsCheckedFirstAndFiltersByQuery() {
        let enabled = [EnabledProviderModel(provider: "p", model: "b", label: "Beta")]
        let items = ProviderModelList.items(available: ["a", "b", "c"], enabled: enabled, choices: [])
        XCTAssertEqual(items.map(\.model), ["b", "a", "c"])
        XCTAssertEqual(ProviderModelList.filtered(items, onlyChecked: true, query: "").map(\.model), ["b"])
        XCTAssertEqual(ProviderModelList.filtered(items, onlyChecked: false, query: "bet").map(\.model), ["b"], "the label is searched too")
        XCTAssertEqual(ProviderModelList.filtered(items, onlyChecked: false, query: "c").map(\.model), ["c"])
    }

    func testRemoveDialogNamesCountAndWhereChatsGo() {
        let pick = ModelSuccessor.Pick(provider: "o", providerLabel: "OpenRouter", model: "glm", name: "GLM Flash")
        XCTAssertEqual(
            ProviderRemoveCopy.message(modelCount: 5, servesChats: true, successor: pick),
            "Its connection settings are deleted and its 5 models leave the chat menu. Chats switch to GLM Flash from OpenRouter. This cannot be undone."
        )
        XCTAssertEqual(
            ProviderRemoveCopy.message(modelCount: 0, servesChats: false, successor: nil),
            "Its connection settings are deleted. This cannot be undone."
        )
    }
}

/// Opt-in snapshots of Settings › Providers (`MOKUN_VISUAL_SNAPSHOT_DIR`, like the settings panes): the wide
/// master/detail with a rejected key, the same in the narrow two-level layout, the empty setup page and the Add sheet.
@MainActor
final class ProvidersPaneVisualSnapshotTests: XCTestCase {
    private func settings() throws -> AppSettings {
        let json = Data(#"""
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,"requestTimeoutMs":60000,
         "maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,"maxImageSizeMb":8,"provider":"openrouter","defaultModel":"glm-flash",
         "docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,"cavemanLevel":"off","toonOutput":"off","toonDelimiter":",",
         "sessionAutoSave":true,"sessionPath":"","maxContextMessages":80,"skillsEnabled":true,
         "enabledModels":[{"provider":"openrouter","model":"glm-flash"},{"provider":"openrouter","model":"deepseek-flash","label":"Fast one"},
                          {"provider":"anthropic","model":"claude-sample-1"},{"provider":"lmstudio","model":"qwen-local"}],
         "customProviders":[{"id":"abc","name":"Splash","baseUrl":"http://127.0.0.1:8080/v1","apiKey":""}]}
        """#.utf8)
        return try JSONDecoder().decode(AppSettings.self, from: json)
    }

    private func info(_ id: String, _ name: String, description: String, isLocal: Bool = false, signIn: String? = nil, fields: [ProviderFieldSpec] = []) -> ProviderInfo {
        ProviderInfo(
            id: id, name: name, description: description, isLocal: isLocal, requiresApiKey: !isLocal, defaultBaseUrl: "http://127.0.0.1:1234/v1",
            docsUrl: "https://example.test/keys", isActive: false, keyedCredentials: true, baseUrlChoices: nil, signIn: signIn,
            credentialFields: fields, providerNotice: nil
        )
    }

    private func render(_ name: String, width: CGFloat, height: CGFloat = 720, connected: Bool, scheme: ColorScheme = .light, target: ProvidersTarget? = nil) async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let appState = MokunAppState()
        appState.providersTarget = target
        let api = MokunAPIService.shared
        var loaded = try settings()
        if !connected { loaded.enabledModels = []; loaded.customProviders = []; loaded.provider = "" }
        api.cachedSettings = loaded
        api.cachedProviderCatalog = [
            info("openrouter", "OpenRouter", description: "Hosted gateway to many models",
                 fields: [ProviderFieldSpec(kind: "apiKey", setting: "openRouterApiKey", placeholder: "sk-or-…", optional: nil, secret: true)]),
            info("anthropic", "Anthropic", description: "Hosted API by Anthropic",
                 fields: [ProviderFieldSpec(kind: "apiKey", setting: "anthropicApiKey", placeholder: "sk-ant-…", optional: nil, secret: true),
                          ProviderFieldSpec(kind: "baseUrl", setting: "anthropicBaseUrl", placeholder: "", optional: true, secret: nil)]),
            info("lmstudio", "LM Studio", description: "Local model server", isLocal: true,
                 fields: [ProviderFieldSpec(kind: "baseUrl", setting: "lmStudioBaseUrl", placeholder: "http://127.0.0.1:1234/v1", optional: nil, secret: nil)]),
            info("openai", "OpenAI", description: "Hosted API by OpenAI")
        ]
        var state = try PreviewFixtures.decodeAgentState()
        state.connectedProviders = connected ? [
            ConnectedProviderRow(provider: "custom:abc", label: "Splash", kind: .custom, enabledModelCount: 0, credential: .notRequired, isLive: false),
            ConnectedProviderRow(provider: "openrouter", label: "OpenRouter", kind: .apiKey, enabledModelCount: 2, credential: .ok, isLive: true),
            ConnectedProviderRow(provider: "anthropic", label: "Anthropic", kind: .apiKey, enabledModelCount: 1, credential: .rejected, isLive: false),
            ConnectedProviderRow(provider: "lmstudio", label: "LM Studio", kind: .local, enabledModelCount: 1, credential: .notRequired, isLive: false)
        ] : []
        state.providerCatalogStatus = []
        api.currentState = state
        let root = ProvidersView()
            .environment(appState)
            .environment(api)
            .frame(width: width, height: height)
            .background(MokunTheme.windowBackground)
            .environment(\.colorScheme, scheme)
        let appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
        let host = NSHostingView(rootView: root)
        host.appearance = appearance
        host.frame = NSRect(x: 0, y: 0, width: width, height: height)
        let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
        window.appearance = appearance
        window.contentView = host
        window.orderFrontRegardless()
        try await Task.sleep(for: .milliseconds(1800))
        host.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
        host.cacheDisplay(in: host.bounds, to: rep)
        try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: dir.appendingPathComponent("providers-\(name).png"))
        window.orderOut(nil)
    }

    func testPanes() async throws {
        try await render("wide-anthropic", width: 1000, connected: true, target: .provider("anthropic"))
        try await render("wide-all-models", width: 1000, connected: true, target: .allModels)
        try await render("wide-dark", width: 1000, connected: true, scheme: .dark, target: .provider("openrouter"))
        try await render("narrow-list", width: 520, connected: true)
        try await render("short-window", width: 1000, height: 170, connected: true, target: .allModels)
        try await render("empty", width: 1000, connected: false)
    }
}
