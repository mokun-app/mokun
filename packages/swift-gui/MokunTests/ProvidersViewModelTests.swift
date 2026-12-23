import XCTest
@testable import Mokun

@MainActor
final class ProvidersViewModelTests: XCTestCase {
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
          "provider": "lmstudio",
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

    func testOneUnreadableListRowKeepsTheOtherModelsAndSlots() throws {
        let base = try JSONSerialization.jsonObject(with: JSONEncoder().encode(sampleSettings())) as! [String: Any]
        var payload = base
        payload["enabledModels"] = [
            ["provider": "anthropic", "model": "claude-test"],
            ["provider": "opencodego", "model": "ds-flash", "contextTokens": "128k"],
            ["provider": "custom:studio", "model": "glm-test"]
        ]
        payload["customProviders"] = ["not a slot", ["id": "studio", "name": "Studio", "baseUrl": "http://10.0.0.5:8080/v1"]]
        let settings = try JSONDecoder().decode(
            AppSettings.self, from: JSONSerialization.data(withJSONObject: payload)
        )
        XCTAssertEqual(settings.enabledModels.map(\.model), ["claude-test", "glm-test"])
        XCTAssertEqual(settings.customProviders.map(\.id), ["studio"])
    }

    func testWhatIsTypedIsTakenOnceBeforeAnotherProviderIsSelected() {
        let viewModel = ProvidersViewModel()
        viewModel.selectProvider("finch")
        var taken: [String] = []
        viewModel.openField.note { taken.append(viewModel.editingProviderId) }
        viewModel.selectProvider("wren")
        viewModel.selectProvider("finch")
        XCTAssertEqual(taken, ["finch"])
    }

    func testRemovingAProviderForgetsOnlyItsOwnKeys() {
        let stored = [
            "anthropicApiKey": "ant-1",
            "\(KeychainService.keyedProviderKeyPrefix)opencodego": "ocg-1",
            "\(KeychainService.keyedProviderKeyPrefix)groq": "gsk-1",
            "\(KeychainService.customSlotKeyPrefix)studio": "studio-1",
            "\(KeychainService.customSlotKeyPrefix)other": "other-1"
        ]
        let keyed = [
            ProviderFieldSpec(kind: "apiKey", setting: "map:providerApiKeys:opencodego", placeholder: "…", secret: true),
            ProviderFieldSpec(kind: "baseUrl", setting: "map:providerBaseUrls:opencodego", placeholder: "https://…")
        ]
        let afterKeyed = KeychainService.resolveBundle(
            current: stored,
            from: ProvidersViewModel.forgottenKeys(fields: keyed, customSlotId: nil),
            origin: .userEdit
        )
        XCTAssertEqual(afterKeyed, stored.filter { $0.key != "\(KeychainService.keyedProviderKeyPrefix)opencodego" })

        let afterSlot = KeychainService.resolveBundle(
            current: stored,
            from: ProvidersViewModel.forgottenKeys(fields: [], customSlotId: "studio"),
            origin: .userEdit
        )
        XCTAssertEqual(afterSlot, stored.filter { $0.key != "\(KeychainService.customSlotKeyPrefix)studio" })
    }

    func testToggleEnabledModelDoesNotChangeLiveModel() throws {
        let viewModel = ProvidersViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.editingProviderId = "lmstudio"
        XCTAssertEqual(viewModel.settings?.defaultModel, "local")
        XCTAssertEqual(viewModel.settings?.liveProviderId, "lmstudio")
        viewModel.toggleEnabledModel("other", apiService: .shared)
        XCTAssertEqual(viewModel.settings?.defaultModel, "local")
        XCTAssertEqual(viewModel.settings?.liveProviderId, "lmstudio")
        XCTAssertTrue(viewModel.isModelEnabled("other"))
        XCTAssertTrue(viewModel.isModelEnabled("local"))
        viewModel.cancelPendingWork()
    }

    func testAddCustomSlotDoesNotChangeLiveProvider() throws {
        let viewModel = ProvidersViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.addCustomSlot(apiService: .shared)
        XCTAssertEqual(viewModel.settings?.liveProviderId, "lmstudio")
        XCTAssertEqual(viewModel.extraCustomSlots.count, 1)
        XCTAssertFalse(viewModel.settings?.customProviders.contains { $0.id == AppSettings.legacyCustomSlotId } ?? true)
        XCTAssertTrue(viewModel.editingProviderId.hasPrefix("custom:"))
        viewModel.cancelPendingWork()
    }

    func testAddCustomSlotAppendsAfterExistingExtras() throws {
        let viewModel = ProvidersViewModel()
        var settings = try sampleSettings()
        settings.customProviders = [
            CustomProviderSlot(id: "eden", name: "Eden"),
            CustomProviderSlot(id: AppSettings.legacyCustomSlotId, name: "Custom")
        ]
        viewModel.settings = settings
        viewModel.addCustomSlot(apiService: .shared)
        let extras = viewModel.extraCustomSlots
        XCTAssertEqual(extras.map(\.name), ["Eden", "Custom 3"])
        XCTAssertEqual(extras.first?.id, "eden")
        viewModel.cancelPendingWork()
    }

    func testRenameEditingSlotKeepsTypedNameOnTheTile() throws {
        let viewModel = ProvidersViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.addCustomSlot(apiService: .shared)
        viewModel.renameEditingSlot("  Eden AI")
        XCTAssertEqual(viewModel.editingSlotName(), "  Eden AI")
        XCTAssertEqual(viewModel.extraCustomSlots.first?.displayName, "Eden AI")
        viewModel.cancelPendingWork()
    }

    func testNextExtraDisplayNameSkipsTakenLabels() {
        let existing = [
            CustomProviderSlot(id: "a", name: "Custom 2"),
            CustomProviderSlot(id: "b", name: "Custom 3")
        ]
        XCTAssertEqual(CustomProviderSlot.nextExtraDisplayName(existing: existing), "Custom 4")
        XCTAssertEqual(CustomProviderSlot.nextExtraDisplayName(existing: []), "Custom 2")
    }

    func testCatalogGroupsByProviderName() throws {
        var settings = try sampleSettings()
        settings.customProviders = [
            CustomProviderSlot(id: "eden", name: "Eden AI", baseUrl: "https://api.edenai.co/v2/llm")
        ]
        settings.enabledModels = [
            EnabledProviderModel(provider: "lmstudio", model: "local"),
            EnabledProviderModel(provider: "custom:eden", model: "gpt-4.1"),
            EnabledProviderModel(provider: "lmstudio", model: "other")
        ]
        // Names come from the runtime's provider list, slot names from the slot.
        let catalog = [
            ProviderInfo(id: "lmstudio", name: "LM Studio", description: "", isLocal: true,
                         requiresApiKey: false, defaultBaseUrl: "http://localhost:1234/v1",
                         docsUrl: nil, isActive: true)
        ]
        let groups = settings.catalogGroups(catalog: catalog)
        XCTAssertEqual(groups.map(\.providerId), ["lmstudio", "custom:eden"])
        XCTAssertEqual(groups.map(\.providerName), ["LM Studio", "Eden AI"])
        XCTAssertEqual(groups[0].models.map(\.model), ["local", "other"])
    }

    func testRenameKeepsIdentityAndLimitsAndClearsOnBlankOrId() {
        let list = [
            EnabledProviderModel(provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", contextTokens: 32_000),
            EnabledProviderModel(provider: "lmstudio", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf")
        ]
        let named = list.renaming(provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", to: "  Qwen big  ")
        XCTAssertEqual(named.count, 2)
        XCTAssertEqual(named[0].label, "Qwen big")
        XCTAssertEqual(named[0].contextTokens, 32_000)
        XCTAssertTrue(named[0].hasOverrides)
        XCTAssertNil(named[1].label)
        XCTAssertEqual(named[0].id, list[0].id)
        XCTAssertEqual(named[0].shownName, "Qwen big")
        XCTAssertEqual(named.shownName(provider: "lmstudio", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf"), "Qwen3.6-35B-A3B-Q4_K_M")
        let blank = named.renaming(provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", to: "   ")
        XCTAssertNil(blank[0].label)
        let sameAsId = named.renaming(provider: "llamacpp", model: "Qwen3.6-35B-A3B-Q4_K_M.gguf", to: "Qwen3.6-35B-A3B-Q4_K_M.gguf")
        XCTAssertNil(sameAsId[0].label)
        XCTAssertEqual(list.renaming(provider: "ollama", model: "none", to: "x"), list)
    }

    func testRemoveDropsOnlyThatProviderAndModel() {
        let list = [
            EnabledProviderModel(provider: "llamacpp", model: "m"),
            EnabledProviderModel(provider: "lmstudio", model: "m")
        ]
        XCTAssertEqual(list.removing(provider: "llamacpp", model: "m").map(\.provider), ["lmstudio"])
        XCTAssertEqual(list.removing(provider: "llamacpp", model: "other"), list)
    }

    func testLabelRoundTripsAndStaysOutOfOverrides() throws {
        let entry = EnabledProviderModel(provider: "llamacpp", model: "m.gguf", label: "Mine")
        XCTAssertFalse(entry.hasOverrides)
        let data = try JSONEncoder().encode(entry)
        XCTAssertEqual(try JSONDecoder().decode(EnabledProviderModel.self, from: data).label, "Mine")
        let old = Data(#"{"provider":"p","model":"m"}"#.utf8)
        XCTAssertNil(try JSONDecoder().decode(EnabledProviderModel.self, from: old).label)
    }

    func testSettingsRenameAndRemoveSeedAnEmptyList() throws {
        var settings = try sampleSettings()
        settings.enabledModels = []
        let renamed = settings.renamingEnabledModel(provider: "lmstudio", model: "local", to: "Daily")
        XCTAssertEqual(renamed.shownModelName(provider: "lmstudio", model: "local"), "Daily")
        XCTAssertEqual(renamed.enabledModels.count, 1)
        XCTAssertEqual(renamed.removingEnabledModel(provider: "lmstudio", model: "local").enabledModels, [])
    }

    func testCatalogGroupsHideUnavailableModelsAndDropEmptiedGroups() throws {
        var settings = try sampleSettings()
        settings.enabledModels = [
            EnabledProviderModel(provider: "lmstudio", model: "local"),
            EnabledProviderModel(provider: "openrouter", model: "vendor/retired:free"),
            EnabledProviderModel(provider: "openrouter", model: "vendor/kept"),
            EnabledProviderModel(provider: "openai", model: "gpt-old")
        ]
        let gone = [
            UnavailableModelRef(provider: "openrouter", model: "vendor/retired:free"),
            UnavailableModelRef(provider: "openai", model: "gpt-old")
        ]
        let groups = settings.catalogGroups(catalog: [], hiding: gone)
        XCTAssertEqual(groups.map(\.providerId), ["lmstudio", "openrouter"])
        XCTAssertEqual(groups[1].models.map(\.model), ["vendor/kept"])
        // The setting itself is untouched.
        XCTAssertEqual(settings.enabledModels.count, 4)
        XCTAssertEqual(settings.catalogGroups(catalog: []).flatMap(\.models).count, 4)
    }

    func testEmptyCatalogSeedsFromLiveModel() throws {
        var settings = try sampleSettings()
        settings.provider = "openai"
        settings.defaultModel = "gpt-4.1"
        settings.enabledModels = []
        let groups = settings.catalogGroups(catalog: [])
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups[0].providerId, "openai")
        XCTAssertEqual(groups[0].models.map(\.model), ["gpt-4.1"])
    }

    func testSetReliabilityTierOverrideUpdatesSettings() throws {
        let viewModel = ProvidersViewModel()
        viewModel.settings = try sampleSettings()
        XCTAssertEqual(viewModel.settings?.modelReliabilityTierOverride, "auto")
        viewModel.setReliabilityTierOverride("capable", apiService: .shared)
        XCTAssertEqual(viewModel.settings?.modelReliabilityTierOverride, "capable")
        viewModel.cancelPendingWork()
    }

    func testCancelPendingWorkAbortsTestConnectionFlight() async throws {
        let viewModel = ProvidersViewModel()
        viewModel.settings = try sampleSettings()
        viewModel.refreshModels(apiService: .shared)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(80))
        viewModel.cancelPendingWork()
        XCTAssertTrue(viewModel.availableModels.isEmpty)
    }

    func testRemoveLiveExtraSlotLeavesTheProviderUnset() throws {
        let viewModel = ProvidersViewModel()
        var settings = try sampleSettings()
        settings.provider = "custom:eden"
        settings.customProviders = [
            CustomProviderSlot(id: "eden", name: "Eden", baseUrl: "https://api.edenai.co/v2/llm")
        ]
        viewModel.settings = settings
        viewModel.removeCustomSlot("eden", apiService: .shared)
        XCTAssertEqual(viewModel.settings?.provider, "")
        XCTAssertEqual(viewModel.settings?.hasSelectedProvider, false)
        XCTAssertTrue(viewModel.settings?.customProviders.isEmpty ?? false)
        viewModel.cancelPendingWork()
    }

    func testRemoveLiveExtraSlotFallsBackToTheLegacyCustomSlotWhenItHasAUrl() throws {
        let viewModel = ProvidersViewModel()
        var settings = try sampleSettings()
        settings.provider = "custom:eden"
        settings.customProviders = [
            CustomProviderSlot(id: "eden", name: "Eden"),
            CustomProviderSlot(id: AppSettings.legacyCustomSlotId, name: "Custom", baseUrl: "https://example.invalid/v1")
        ]
        viewModel.settings = settings
        viewModel.removeCustomSlot("eden", apiService: .shared)
        XCTAssertEqual(viewModel.settings?.liveProviderId, "custom")
        viewModel.cancelPendingWork()
    }

    func testMissingOrEmptyProviderDecodesAsNone() throws {
        let missing = try JSONDecoder().decode(AppSettings.self, from: try settingsJSON(provider: nil))
        let empty = try JSONDecoder().decode(AppSettings.self, from: try settingsJSON(provider: ""))
        for settings in [missing, empty] {
            XCTAssertEqual(settings.liveProviderId, "")
            XCTAssertFalse(settings.hasSelectedProvider)
            XCTAssertFalse(settings.isLocalServingProvider())
            XCTAssertFalse(settings.isCatalogModelEnabled("local", provider: ""))
            XCTAssertFalse(settings.isCatalogModelEnabled("local", provider: "lmstudio"))
            // A leftover chat model must not conjure a provider-less (or LM Studio) catalog row.
            XCTAssertTrue(settings.catalogGroups(catalog: []).isEmpty)
        }
    }

    func testEveryLocalProviderMayCarryAnOptionalKeyInTheCatalogMap() throws {
        var settings = try JSONDecoder().decode(AppSettings.self, from: try settingsJSON(provider: "llamacpp"))
        XCTAssertTrue(settings.isLocalServingProvider())
        for id in ["lmstudio", "ollama", "llamacpp"] {
            XCTAssertFalse(settings.hasApiKey(forProvider: id))
            settings.setTextValue("key-\(id)", forSetting: "map:providerApiKeys:\(id)")
            XCTAssertTrue(settings.hasApiKey(forProvider: id))
        }
    }

    func testExplicitLocalProviderIsKept() throws {
        let settings = try JSONDecoder().decode(AppSettings.self, from: try settingsJSON(provider: " ollama "))
        XCTAssertEqual(settings.liveProviderId, "ollama")
        XCTAssertTrue(settings.isLocalServingProvider())
        XCTAssertEqual(settings.catalogGroups(catalog: []).map(\.providerId), ["ollama"])
    }

    func testOpeningTheProvidersPaneWithNoProviderSelectsNoCardAndFetchesNothing() throws {
        let viewModel = ProvidersViewModel()
        XCTAssertEqual(viewModel.editingProviderId, "", "no card is preselected before settings load")
        XCTAssertEqual(viewModel.liveProviderId, "")
        let settings = try JSONDecoder().decode(AppSettings.self, from: try settingsJSON(provider: ""))
        viewModel.settings = settings
        XCTAssertEqual(viewModel.liveProviderId, "")
        XCTAssertFalse(viewModel.isLoadingModels, "only Refresh starts a model fetch")
        XCTAssertTrue(viewModel.availableModels.isEmpty)
        viewModel.cancelPendingWork()
    }

    private func settingsJSON(provider: String?) throws -> Data {
        var object = try XCTUnwrap(
            JSONSerialization.jsonObject(with: try encodedSampleSettings()) as? [String: Any]
        )
        object["provider"] = provider
        if provider == nil { object.removeValue(forKey: "provider") }
        return try JSONSerialization.data(withJSONObject: object)
    }

    private func encodedSampleSettings() throws -> Data {
        try JSONEncoder().encode(try sampleSettings())
    }

    func testProviderLabelsComeFromTheRuntimeListAndSlotNames() throws {
        let slots = [CustomProviderSlot(id: "eden", name: "Eden AI")]
        let catalog = [
            ProviderInfo(id: "openai", name: "OpenAI", description: "", isLocal: false,
                         requiresApiKey: true, defaultBaseUrl: "https://api.openai.com/v1",
                         docsUrl: nil, isActive: false)
        ]
        XCTAssertEqual(ProviderLabels.label(for: "custom:eden", slots: slots), "Eden AI")
        XCTAssertEqual(ProviderLabels.label(for: "openai", catalog: catalog), "OpenAI")
        XCTAssertEqual(ProviderLabels.label(for: "zai", catalog: catalog), "zai", "unknown ids show raw until the list loads")
    }

    func testProviderRowsDecodeCatalogFieldsFromTheRuntime() throws {
        let json = Data(#"""
        [{"id":"zai","name":"Z.AI","description":"GLM","isLocal":false,"requiresApiKey":true,
          "defaultBaseUrl":"https://api.z.ai/api/paas/v4","docsUrl":null,"isActive":false,
          "keyedCredentials":true,"baseUrlChoices":[{"label":"China (BigModel)","baseUrl":"https://open.bigmodel.cn/api/paas/v4"}]},
         {"id":"openai","name":"OpenAI","description":"","isLocal":false,"requiresApiKey":true,
          "defaultBaseUrl":"https://api.openai.com/v1","docsUrl":null,"isActive":true}]
        """#.utf8)
        let rows = try JSONDecoder().decode([ProviderInfo].self, from: json).map(ProviderDef.init(info:))
        XCTAssertTrue(rows[0].keyedCredentials)
        XCTAssertEqual(rows[0].baseUrlChoices.first?.label, "China (BigModel)")
        XCTAssertFalse(rows[1].keyedCredentials)
        XCTAssertTrue(rows[1].baseUrlChoices.isEmpty)
    }

    func testFetchModelsBadgeShowsFetchedModelCount() {
        XCTAssertEqual(TestConnectionResult(success: true, models: ["a", "b"], error: nil).successBadgeText, "2 models")
        XCTAssertEqual(TestConnectionResult(success: true, models: ["a"], error: nil).successBadgeText, "1 model")
        XCTAssertEqual(TestConnectionResult(success: true, models: [], error: nil).successBadgeText, "Connected")
        XCTAssertEqual(TestConnectionResult(success: true, models: nil, error: nil).successBadgeText, "Connected")
    }

    func testModelLimitsParseFormatAndSummary() throws {
        XCTAssertEqual(ModelLimitsFormat.parse("200k"), 200_000)
        XCTAssertEqual(ModelLimitsFormat.parse("1m"), 1_000_000)
        XCTAssertEqual(ModelLimitsFormat.parse("131_072"), 131_072)
        XCTAssertNil(ModelLimitsFormat.parse(""))
        XCTAssertNil(ModelLimitsFormat.parse("12"))
        XCTAssertNil(ModelLimitsFormat.parse("inf"))
        XCTAssertNil(ModelLimitsFormat.parse("infk"))
        XCTAssertNil(ModelLimitsFormat.parse("1e30"))
        XCTAssertNil(ModelLimitsFormat.parse("nan"))
        XCTAssertNil(ModelLimitsFormat.parse("99999999999999m"))
        XCTAssertEqual(ModelLimitsFormat.format(1_000_000), "1m")
        XCTAssertEqual(ModelLimitsFormat.format(131_072), "131072")
        XCTAssertNil(ModelLimitsFormat.summary(EnabledProviderModel(provider: "openai", model: "gpt-5.4")))
        XCTAssertEqual(
            ModelLimitsFormat.summary(EnabledProviderModel(provider: "azure", model: "coder", contextTokens: 200_000, ref: "gpt-5.4")),
            "= gpt-5.4 · 200k context"
        )
    }

    func testEnabledModelOverridesRoundTripThroughJSON() throws {
        let json = Data(#"{"provider":"azure","model":"coder","contextTokens":200000,"ref":"gpt-5.4"}"#.utf8)
        let decoded = try JSONDecoder().decode(EnabledProviderModel.self, from: json)
        XCTAssertEqual(decoded.contextTokens, 200_000)
        XCTAssertNil(decoded.outputTokens)
        let plain = try JSONDecoder().decode(EnabledProviderModel.self, from: Data(#"{"provider":"openai","model":"gpt-5.4"}"#.utf8))
        XCTAssertFalse(plain.hasOverrides)
        let encoded = String(data: try JSONEncoder().encode(plain), encoding: .utf8) ?? ""
        XCTAssertFalse(encoded.contains("contextTokens"))
    }

    // MARK: - Runtime-declared provider fields

    func testProviderInfoDecodesTheRuntimesFieldLayout() throws {
        let json = Data("""
        {"id":"azure","name":"Azure OpenAI","description":"","isLocal":false,"requiresApiKey":true,
         "defaultBaseUrl":"","docsUrl":null,"isActive":false,
         "credentialFields":[
           {"kind":"endpoint","setting":"azureEndpoint","placeholder":"https://example.openai.azure.com"},
           {"kind":"apiKey","setting":"azureApiKey","placeholder":"…","secret":true}],
         "providerNotice":"azure_deployment_names"}
        """.utf8)
        let def = ProviderDef(info: try JSONDecoder().decode(ProviderInfo.self, from: json))
        XCTAssertEqual(def.credentialFields.map(\.setting), ["azureEndpoint", "azureApiKey"])
        XCTAssertEqual(def.credentialFields[1].secret, true)
        XCTAssertNotNil(ProviderFieldText.notice(def.notice))
        XCTAssertNil(ProviderFieldText.notice("a_notice_from_a_newer_runtime"))
    }

    func testDeclaredSettingReadsAndWritesFlatAndKeyedFields() throws {
        var settings = try sampleSettings()
        settings.setTextValue("sk-test", forSetting: "anthropicApiKey")
        settings.setTextValue("https://eu.example.test/v1", forSetting: "map:providerBaseUrls:acme")
        settings.setTextValue("key-acme", forSetting: "map:providerApiKeys:acme")
        XCTAssertEqual(settings.anthropicApiKey, "sk-test")
        XCTAssertEqual(settings.textValue(forSetting: "anthropicApiKey"), "sk-test")
        XCTAssertEqual(settings.providerBaseUrls["acme"], "https://eu.example.test/v1")
        XCTAssertEqual(settings.textValue(forSetting: "map:providerApiKeys:acme"), "key-acme")
        XCTAssertNil(settings.textValue(forSetting: "aSettingFromANewerRuntime"))
    }
}

