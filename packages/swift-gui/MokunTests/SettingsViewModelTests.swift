import XCTest
@testable import Mokun

@MainActor
final class SettingsViewModelTests: XCTestCase {
    private func sampleSettings() throws -> AppSettings {
        let json = Data("""
        {
          "themeId": "system",
          "maxContextTokens": 32000,
          "autoRefreshModels": true,
          "showTokenCounts": true,
          "requestTimeoutMs": 60000,
          "maxRetries": 2,
          "safetyBufferPercent": 10,
          "maxTurns": 40,
          "maxImageSizeMb": 8,
          "defaultModel": "local",
          "docSyncEnabled": false,
          "docSyncTech": "",
          "mcpEnabled": true,
          "cavemanLevel": "off",
          "toonOutput": "off",
          "toonDelimiter": ",",
          "sessionAutoSave": true,
          "sessionPath": "",
          "maxContextMessages": 80,
          "skillsEnabled": true
        }
        """.utf8)
        return try JSONDecoder().decode(AppSettings.self, from: json)
    }

    func testSubAgentSettingsDefaultWhenKeysAreMissing() throws {
        let settings = try sampleSettings()
        XCTAssertFalse(settings.subAgentsEnabled)
        XCTAssertEqual(settings.subAgentModel, "")
        XCTAssertEqual(settings.subAgentProvider, "")
        XCTAssertEqual(settings.maxConcurrentSubAgents, 2)
    }

    func testSubAgentSettingsDecodeAndRoundTrip() throws {
        let encoded = try JSONEncoder().encode(try sampleSettings())
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        object["subAgentsEnabled"] = true
        object["subAgentModel"] = "qwen-small"
        object["subAgentProvider"] = "openrouter"
        object["maxConcurrentSubAgents"] = 3
        let data = try JSONSerialization.data(withJSONObject: object)
        let settings = try JSONDecoder().decode(AppSettings.self, from: data)
        XCTAssertTrue(settings.subAgentsEnabled)
        XCTAssertEqual(settings.subAgentModel, "qwen-small")
        XCTAssertEqual(settings.subAgentProvider, "openrouter")
        XCTAssertEqual(settings.maxConcurrentSubAgents, 3)
    }

    func testDesignEverywhereDefaultsOnAndSurvivesASave() throws {
        let defaults = try sampleSettings()
        XCTAssertTrue(defaults.designEverywhere)

        var settings = defaults
        settings.designEverywhere = false
        let encoded = try JSONEncoder().encode(settings)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        XCTAssertEqual(object["designEverywhere"] as? Bool, false)
        XCTAssertFalse(try JSONDecoder().decode(AppSettings.self, from: encoded).designEverywhere)
    }

    func testDefaultDesignSystemSurvivesASave() throws {
        let defaults = try sampleSettings()
        XCTAssertNil(defaults.defaultDesignSystem)
        let untouched = try JSONSerialization.jsonObject(with: JSONEncoder().encode(defaults)) as? [String: Any]
        XCTAssertNil(untouched?["defaultDesignSystem"])

        var settings = defaults
        settings.defaultDesignSystem = "minimal"
        let encoded = try JSONEncoder().encode(settings)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: encoded) as? [String: Any])
        XCTAssertEqual(object["defaultDesignSystem"] as? String, "minimal")
        XCTAssertEqual(try JSONDecoder().decode(AppSettings.self, from: encoded).defaultDesignSystem, "minimal")
    }

    func testSubAgentModelChoiceReadsTheComposerCatalog() throws {
        var settings = try sampleSettings()
        settings.provider = "lmstudio"
        settings.enabledModels = [
            EnabledProviderModel(provider: "lmstudio", model: "qwen3.6-35b"),
            EnabledProviderModel(provider: "openrouter", model: "vendor/small")
        ]

        XCTAssertEqual(RoleCatalogModelChoice.resolve(provider: "", model: "", settings: settings), .sameAsChat)
        XCTAssertEqual(RoleCatalogModelChoice.resolve(provider: "openrouter", model: "  ", settings: settings), .sameAsChat)
        // An empty provider means the chat's provider.
        XCTAssertEqual(
            RoleCatalogModelChoice.resolve(provider: "", model: "qwen3.6-35b", settings: settings),
            .catalog(EnabledProviderModel(provider: "lmstudio", model: "qwen3.6-35b"))
        )
        XCTAssertEqual(
            RoleCatalogModelChoice.resolve(provider: "openrouter", model: "vendor/small", settings: settings),
            .catalog(EnabledProviderModel(provider: "openrouter", model: "vendor/small"))
        )
        // A saved id the catalog no longer lists stays visible instead of reading as "Same as chat".
        XCTAssertEqual(
            RoleCatalogModelChoice.resolve(provider: "ollama", model: "qwen3.6-35b", settings: settings),
            .unlisted(provider: "ollama", model: "qwen3.6-35b")
        )
    }

    func testCancelPendingWorkDropsScheduledSave() async throws {
        let viewModel = SettingsViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.scheduleSave(
            apiService: MokunAPIService.shared,
            delayMilliseconds: 200,
            onSuccess: { XCTFail("cancelled save should not succeed") },
            onFailure: { _ in XCTFail("cancelled save should not fail") }
        )
        let revision = viewModel.saveRevision
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(280))
        XCTAssertEqual(viewModel.saveRevision, revision)
        XCTAssertFalse(viewModel.isSaving)
    }

    func testScheduleSaveBumpsRevisionSoOlderFlightsAreDropped() throws {
        let viewModel = SettingsViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.scheduleSave(apiService: MokunAPIService.shared, delayMilliseconds: 500)
        let first = viewModel.saveRevision
        viewModel.scheduleSave(apiService: MokunAPIService.shared, delayMilliseconds: 500)
        XCTAssertEqual(viewModel.saveRevision, first + 1)
        viewModel.cancelPendingWork()
    }

    func testEditsBuildOnTheNewestSavedSettingsUnlessOwnEditIsPending() throws {
        let viewModel = SettingsViewModel()
        var stale = try sampleSettings()
        stale.defaultModel = "stale"
        viewModel.settings = stale
        var saved = try sampleSettings()
        saved.defaultModel = "saved-by-providers"

        // Nothing of ours pending: another pane's save wins.
        XCTAssertEqual(viewModel.editableSettings(latestSaved: saved)?.defaultModel, "saved-by-providers")

        // Our own unsaved edit must not be replaced.
        viewModel.scheduleSave(apiService: MokunAPIService.shared, delayMilliseconds: 500)
        XCTAssertEqual(viewModel.editableSettings(latestSaved: saved)?.defaultModel, "stale")
        viewModel.cancelPendingWork()
    }

    func testFlushWithoutPendingEditWritesNothing() throws {
        let viewModel = SettingsViewModel()
        viewModel.settings = try sampleSettings()
        let revision = viewModel.saveRevision
        viewModel.flushPendingSave(apiService: MokunAPIService.shared)
        XCTAssertEqual(viewModel.saveRevision, revision)
    }

    func testInsertHookTemplateSeedsValidJsonShape() {
        let viewModel = SettingsViewModel()
        viewModel.insertHookTemplate()
        XCTAssertTrue(viewModel.hooksJson.contains("PreToolUse"))
        XCTAssertTrue(viewModel.hooksJson.contains("PostToolUse"))
        XCTAssertTrue(viewModel.hooksJson.contains("Stop"))
        let data = Data(viewModel.hooksJson.utf8)
        XCTAssertNoThrow(try JSONSerialization.jsonObject(with: data))
    }

    func testCancelPendingWorkClearsPaneTasksWithoutCrashing() {
        let viewModel = SettingsViewModel()
        viewModel.languageServersLoading = true
        viewModel.backupExporting = true
        viewModel.hooksLoading = true
        viewModel.isResetting = true
        viewModel.cancelPendingWork()
        // Flags may still be true until flights observe cancel; cancel itself must be safe.
        XCTAssertNotNil(viewModel)
    }

    func testProjectHooksPayloadDecodesConsentStateIntoANote() throws {
        func decode(_ json: String) throws -> ProjectHooksPayload {
            try JSONDecoder().decode(ProjectHooksPayload.self, from: Data(json.utf8))
        }
        let untrusted = try decode(#"{"path":"/ws/.mokun/hooks.json","json":"{}","trust":{"state":"untrusted","hooksHash":"sha256:x"}}"#)
        XCTAssertEqual(untrusted.trustNote?.hasPrefix("Not approved"), true)
        XCTAssertFalse(untrusted.isTrusted)
        let changed = try decode(#"{"path":"p","json":"{}","trust":{"state":"changed"}}"#)
        XCTAssertEqual(changed.trustNote?.hasPrefix("Changed since you approved it"), true)
        let trusted = try decode(#"{"path":"p","json":"{}","trust":{"state":"trusted"}}"#)
        XCTAssertNil(trusted.trustNote)
        XCTAssertTrue(trusted.isTrusted)
        // Older runtimes send no trust field.
        XCTAssertNil(try decode(#"{"path":"p","json":"{}"}"#).trustNote)
    }

    func testProjectHooksPayloadDecodesImportedClaudeHooksTolerantly() throws {
        func decode(_ json: String) throws -> ProjectHooksPayload {
            try JSONDecoder().decode(ProjectHooksPayload.self, from: Data(json.utf8))
        }
        let untrusted = try decode(#"""
        {"path":"p","json":"{}","trust":{"state":"inactive"},
         "imported":{"sources":["/Users/me/.claude/settings.json","/ws/.claude/settings.local.json"],
                     "json":"{\n  \"enabled\": true\n}",
                     "trust":{"state":"untrusted","hooksHash":"sha256:abc"}}}
        """#)
        let imported = try XCTUnwrap(untrusted.imported)
        XCTAssertEqual(imported.sources, ["/Users/me/.claude/settings.json", "/ws/.claude/settings.local.json"])
        XCTAssertTrue(imported.json.contains("enabled"))
        XCTAssertEqual(imported.trust?.hooksHash, "sha256:abc")
        XCTAssertTrue(imported.needsApproval)
        XCTAssertFalse(imported.isTrusted)
        XCTAssertEqual(imported.trustNote?.hasPrefix("Not approved"), true)

        let changed = try XCTUnwrap(try decode(#"{"path":"p","json":"{}","imported":{"sources":[],"json":"{}","trust":{"state":"changed","hooksHash":"h"}}}"#).imported)
        XCTAssertTrue(changed.needsApproval)
        XCTAssertEqual(changed.trustNote?.hasPrefix("Changed since you approved them"), true)

        let trusted = try XCTUnwrap(try decode(#"{"path":"p","json":"{}","imported":{"sources":["s"],"json":"{}","trust":{"state":"trusted","hooksHash":"h"}}}"#).imported)
        XCTAssertTrue(trusted.isTrusted)
        XCTAssertFalse(trusted.needsApproval)
        XCTAssertNil(trusted.trustNote)

        // No hash → nothing the user could approve exactly; never offer the button.
        let hashless = try XCTUnwrap(try decode(#"{"path":"p","json":"{}","imported":{"sources":["s"],"json":"{}","trust":{"state":"untrusted"}}}"#).imported)
        XCTAssertFalse(hashless.needsApproval)

        // Absent (older runtime / no Claude hooks) and malformed blocks keep the pane loading.
        XCTAssertNil(try decode(#"{"path":"p","json":"{}","trust":{"state":"trusted"}}"#).imported)
        let malformed = try decode(#"{"path":"p","json":"{}","trust":{"state":"trusted"},"imported":"oops"}"#)
        XCTAssertNil(malformed.imported)
        XCTAssertTrue(malformed.isTrusted)
        let partial = try XCTUnwrap(try decode(#"{"path":"p","json":"{}","imported":{"json":"{}"}}"#).imported)
        XCTAssertEqual(partial.sources, [])
        XCTAssertNil(partial.trust)
        XCTAssertFalse(partial.needsApproval)
    }

    func testBackupResultSurfacesRestoredConfigAndRedaction() throws {
        let imported = Data(#"{"success": true, "restoredConsentConfig": ["mcpServers", "permissionRules"], "skippedDecisions": ["trust:a", "seal:b"]}"#.utf8)
        let importResult = try JSONDecoder().decode(MokunAPIService.MokunBackupResult.self, from: imported)
        let notice = try XCTUnwrap(importResult.importNotice)
        XCTAssertTrue(notice.contains("mcpServers"))
        XCTAssertTrue(notice.contains("2"))

        let exported = Data(#"{"success": true, "encrypted": false, "redaction": "secrets"}"#.utf8)
        let exportResult = try JSONDecoder().decode(MokunAPIService.MokunBackupResult.self, from: exported)
        XCTAssertNotNil(exportResult.exportNotice)
        let exact = Data(#"{"success": true, "redaction": "exact"}"#.utf8)
        XCTAssertNil(try JSONDecoder().decode(MokunAPIService.MokunBackupResult.self, from: exact).exportNotice)
    }

    // MARK: - Chat project scope

    private func settings(model: String) throws -> AppSettings {
        var value = try sampleSettings()
        value.defaultModel = model
        return value
    }

    private func settle() async {
        try? await Task.sleep(for: .milliseconds(120))
    }

    func testChatProjectReloadReadsThatProjectsSettings() async throws {
        let api = StubSettingsAPI()
        api.projectScopeRoot = "/projects/alpha"
        api.served["/projects/alpha"] = try settings(model: "alpha-model")
        api.served[""] = try settings(model: "app-wide")
        let viewModel = SettingsViewModel()
        var applied: [String] = []

        await viewModel.reload(apiService: api) { applied.append($0.defaultModel) }

        XCTAssertEqual(api.refreshedRoots, ["/projects/alpha"])
        XCTAssertEqual(applied, ["alpha-model"])
    }

    func testSharedSpaceAndCodeReadAppWideSettingsWithoutARoot() async throws {
        let api = StubSettingsAPI()
        api.served[""] = try settings(model: "app-wide")
        let viewModel = SettingsViewModel()
        var applied: [String] = []

        await viewModel.reload(apiService: api) { applied.append($0.defaultModel) }
        await viewModel.load(apiService: api)

        XCTAssertEqual(api.refreshedRoots, [nil])
        XCTAssertEqual(api.loadedRoots, [nil])
        XCTAssertEqual(applied, ["app-wide"])
        XCTAssertEqual(viewModel.settings?.defaultModel, "app-wide")
    }

    func testSwitchingProjectReloadsFromTheNewProjectsCache() async throws {
        let api = StubSettingsAPI()
        api.served["/projects/alpha"] = try settings(model: "alpha-model")
        api.served["/projects/beta"] = try settings(model: "beta-model")
        api.served[""] = try settings(model: "app-wide")
        let viewModel = SettingsViewModel()
        var applied: [String] = []

        api.projectScopeRoot = "/projects/alpha"
        await viewModel.reload(apiService: api) { applied.append($0.defaultModel) }
        api.projectScopeRoot = "/projects/beta"
        await viewModel.reload(apiService: api) { applied.append($0.defaultModel) }

        XCTAssertEqual(applied, ["alpha-model", "beta-model"])
        XCTAssertEqual(api.refreshedRoots, ["/projects/alpha", "/projects/beta"])
    }

    func testAnswerForAProjectThatIsNoLongerOpenIsDropped() async throws {
        let api = StubSettingsAPI()
        api.projectScopeRoot = "/projects/alpha"
        api.served["/projects/alpha"] = try settings(model: "alpha-model")
        api.duringRefresh = { api.projectScopeRoot = "/projects/beta" }
        let viewModel = SettingsViewModel()
        var applied: [String] = []

        await viewModel.reload(apiService: api) { applied.append($0.defaultModel) }

        XCTAssertEqual(applied, [])
    }

    func testSaveCarriesTheOpenChatProjectsRoot() async throws {
        let api = StubSettingsAPI()
        api.projectScopeRoot = "/projects/alpha"
        let viewModel = SettingsViewModel()
        viewModel.settings = try settings(model: "edited")

        viewModel.scheduleSave(apiService: api, delayMilliseconds: 10)
        await settle()

        XCTAssertEqual(api.updatedRoots, ["/projects/alpha"])
        XCTAssertEqual(api.updatedModels, ["edited"])
    }

    func testSaveInTheSharedSpaceSendsNoRoot() async throws {
        let api = StubSettingsAPI()
        let viewModel = SettingsViewModel()
        viewModel.settings = try settings(model: "edited")

        viewModel.scheduleSave(apiService: api, delayMilliseconds: 10)
        await settle()

        XCTAssertEqual(api.updatedRoots, [nil])
    }

    func testAnEditInFlightStaysWithTheProjectItWasMadeFor() async throws {
        let api = StubSettingsAPI()
        api.projectScopeRoot = "/projects/alpha"
        let viewModel = SettingsViewModel()
        viewModel.settings = try settings(model: "edited-in-alpha")

        viewModel.scheduleSave(apiService: api, delayMilliseconds: 400)
        api.projectScopeRoot = "/projects/beta"
        viewModel.flushPendingSave(apiService: api)
        await settle()

        XCTAssertEqual(api.updatedRoots, ["/projects/alpha"])
    }

    func testProjectParamsAddTheRootOnlyForAProject() {
        XCTAssertEqual(MokunAPIService.params(["id": "a"], projectRoot: "/p")["workspaceRoot"] as? String, "/p")
        XCTAssertEqual(MokunAPIService.params(["id": "a"], projectRoot: "/p")["id"] as? String, "a")
        XCTAssertNil(MokunAPIService.params(["id": "a"], projectRoot: nil)["workspaceRoot"])
        XCTAssertNil(MokunAPIService.params(["id": "a"], projectRoot: "")["workspaceRoot"])
    }

    func testProjectSettingsNeverEnterTheAppWideCache() throws {
        let api = MokunAPIService.shared
        let appWide = try settings(model: "app-wide")
        let project = try settings(model: "alpha-model")
        let savedCache = (api.cachedSettings, api.cachedProjectSettings)
        defer { (api.cachedSettings, api.cachedProjectSettings) = savedCache }
        api.cachedSettings = appWide
        api.cachedProjectSettings = ["/projects/alpha": project]

        XCTAssertEqual(api.cachedSettings(forProjectRoot: nil)?.defaultModel, "app-wide")
        XCTAssertEqual(api.cachedSettings(forProjectRoot: "/projects/alpha")?.defaultModel, "alpha-model")
        XCTAssertNil(api.cachedSettings(forProjectRoot: "/projects/beta"), "another project has no copy to show")
        XCTAssertEqual(api.cachedSettings?.defaultModel, "app-wide")
    }
}

/// Records the roots the settings load/save path sends; `served` is keyed by root ("" = app-wide).
@MainActor
private final class StubSettingsAPI: SettingsAPI {
    var projectScopeRoot: String?
    var served: [String: AppSettings] = [:]
    var duringRefresh: (() -> Void)?
    private(set) var refreshedRoots: [String?] = []
    private(set) var loadedRoots: [String?] = []
    private(set) var updatedRoots: [String?] = []
    private(set) var updatedModels: [String] = []

    func cachedSettings(forProjectRoot root: String?) -> AppSettings? { nil }

    func refreshSettingsCache(projectRoot: String?) async throws -> AppSettings {
        refreshedRoots.append(projectRoot)
        duringRefresh?()
        guard let value = served[projectRoot ?? ""] else { throw APIError.decodingError }
        return value
    }

    func loadSettingsCached(force: Bool, projectRoot: String?) async -> (settings: AppSettings?, usedCache: Bool) {
        loadedRoots.append(projectRoot)
        return (served[projectRoot ?? ""], false)
    }

    func updateSettings(_ settings: AppSettings, replaceAllowedCommands: Bool, workspaceRoot: String?) async throws -> Bool {
        updatedRoots.append(workspaceRoot)
        updatedModels.append(settings.defaultModel)
        return true
    }
}
