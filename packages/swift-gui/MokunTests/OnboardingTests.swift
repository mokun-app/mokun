import XCTest
@testable import Mokun

final class OnboardingPresentationTests: XCTestCase {
    private func shouldPresent(
        version: Int, arguments: [String] = [], environment: [String: String] = [:], inert: Bool = false
    ) -> Bool {
        OnboardingPresentation.shouldPresent(
            completedVersion: version, arguments: arguments, environment: environment, isInert: inert
        )
    }

    func testShowsUntilTheCurrentVersionIsStored() {
        XCTAssertTrue(shouldPresent(version: 0))
        XCTAssertFalse(shouldPresent(version: OnboardingPresentation.currentVersion))
        XCTAssertFalse(shouldPresent(version: OnboardingPresentation.currentVersion + 1))
    }

    func testLaunchArgumentAndEnvironmentForceIt() {
        XCTAssertTrue(shouldPresent(version: 1, arguments: ["Mokun", "--onboarding"]))
        XCTAssertTrue(shouldPresent(version: 1, environment: ["MOKUN_ONBOARDING": "1"]))
        XCTAssertFalse(shouldPresent(version: 1, environment: ["MOKUN_ONBOARDING": "0"]))
    }

    func testAnInertHostShowsItOnlyWhenForced() {
        XCTAssertFalse(shouldPresent(version: 0, inert: true))
        XCTAssertTrue(shouldPresent(version: 0, arguments: ["--onboarding"], inert: true))
    }

    func testCompletingStoresTheVersion() throws {
        let suite = "onboarding-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertTrue(OnboardingPresentation.shouldPresentAtLaunch(defaults: defaults, arguments: [], environment: [:], isInert: false))
        OnboardingPresentation.markCompleted(defaults: defaults)
        XCTAssertEqual(defaults.integer(forKey: MokunDefaultsKey.onboardingCompletedVersion), OnboardingPresentation.currentVersion)
        XCTAssertFalse(OnboardingPresentation.shouldPresentAtLaunch(defaults: defaults, arguments: [], environment: [:], isInert: false))
    }

    func testStepsWalkForwardAndBack() {
        XCTAssertNil(OnboardingStep.welcome.previous)
        XCTAssertEqual(OnboardingStep.welcome.next, .model)
        XCTAssertEqual(OnboardingStep.model.next, .bring)
        XCTAssertEqual(OnboardingStep.bring.next, .connectors)
        XCTAssertNil(OnboardingStep.ready.next)
        XCTAssertEqual(OnboardingStep.allCases.filter(\.canSkip), [.model, .bring, .connectors, .tools, .style, .about])
    }
}

final class PersonalizationValuesTests: XCTestCase {
    private func settings(extra: String = "") throws -> AppSettings {
        let json = """
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
         "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
         "maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,
         "cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,
         "sessionPath":"","maxContextMessages":80,"skillsEnabled":true\(extra)}
        """
        return try JSONDecoder().decode(AppSettings.self, from: Data(json.utf8))
    }

    func testAnOlderRuntimeWithoutTheFieldsStillDecodes() throws {
        let values = PersonalizationValues(settings: try settings())
        XCTAssertNil(values.length)
        XCTAssertNil(values.tone)
        XCTAssertNil(values.structure)
        XCTAssertNil(values.language)
        XCTAssertTrue(values.hasNoFreeText)
        XCTAssertTrue(values.followsUserLanguage)
    }

    func testTheWireFieldsDecode() throws {
        let extra = """
        ,"answerLength":"thorough","answerTone":"warm","answerStructure":true,"answerEmoji":false,
        "answerLanguage":"de","aboutUser":"Designer","responseInstructions":"Code first","chatSpaceMemoryEnabled":true
        """
        let values = PersonalizationValues(settings: try settings(extra: extra))
        XCTAssertEqual(values.length, .thorough)
        XCTAssertEqual(values.tone, .warm)
        XCTAssertEqual(values.structure, true)
        XCTAssertEqual(values.emoji, false)
        XCTAssertEqual(values.language, "de")
        XCTAssertFalse(values.followsUserLanguage)
        XCTAssertEqual(values.aboutUser, "Designer")
        XCTAssertEqual(values.responseInstructions, "Code first")
        XCTAssertTrue(values.remembersChats)
    }

    func testAnUnknownEnumValueFromANewerRuntimeReadsAsUnset() throws {
        let values = PersonalizationValues(settings: try settings(extra: ",\"answerLength\":\"epic\""))
        XCTAssertNil(values.length)
    }

    func testApplyLeavesUntouchedFieldsOutOfTheWrite() throws {
        var untouched = try settings()
        PersonalizationValues(settings: untouched).apply(to: &untouched)
        let encoded = try JSONSerialization.jsonObject(with: JSONEncoder().encode(untouched)) as? [String: Any]
        for key in ["answerLength", "answerTone", "answerStructure", "answerEmoji", "answerLanguage", "aboutUser", "responseInstructions"] {
            XCTAssertNil(encoded?[key], key)
        }

        var edited = untouched
        var values = PersonalizationValues(settings: edited)
        values.length = .brief
        values.tone = .neutral
        values.aboutUser = "Backend developer"
        values.apply(to: &edited)
        let wire = try JSONSerialization.jsonObject(with: JSONEncoder().encode(edited)) as? [String: Any]
        XCTAssertEqual(wire?["answerLength"] as? String, "brief")
        XCTAssertEqual(wire?["answerTone"] as? String, "neutral")
        XCTAssertEqual(wire?["aboutUser"] as? String, "Backend developer")
        XCTAssertNil(wire?["answerEmoji"])
    }

    func testFreeTextIsHeldToTheLimit() {
        let long = String(repeating: "a", count: PersonalizationValues.textLimit + 40)
        XCTAssertEqual(PersonalizationValues.clamped(long).count, PersonalizationValues.textLimit)
        let emoji = String(repeating: "👩‍💻", count: PersonalizationValues.textLimit)
        XCTAssertLessThanOrEqual(PersonalizationValues.clamped(emoji).utf16.count, PersonalizationValues.textLimit)
    }

    func testPreferredNameIsOneLineHeldToItsLimit() throws {
        XCTAssertEqual(PersonalizationValues.clampedName("Alex\nRivera"), "Alex Rivera")
        XCTAssertEqual(PersonalizationValues.clampedName(String(repeating: "a", count: 90)).count, PersonalizationValues.nameLimit)

        let untouched = try settings()
        XCTAssertNil(untouched.preferredName)
        var edited = untouched
        var values = PersonalizationValues(settings: edited)
        values.preferredName = "Alex"
        values.apply(to: &edited)
        let wire = try JSONSerialization.jsonObject(with: JSONEncoder().encode(edited)) as? [String: Any]
        XCTAssertEqual(wire?["preferredName"] as? String, "Alex")
    }

    func testStartGreetingUsesTheNameByTimeOfDayAndOtherwiseThePlayfulLine() throws {
        func date(hour: Int) throws -> Date {
            try XCTUnwrap(Calendar.current.date(bySettingHour: hour, minute: 0, second: 0, of: Date()))
        }
        let morning = WelcomeGreetings.greeting(preferredName: " Alex ", playful: "Playful", now: try date(hour: 8))
        XCTAssertTrue(morning.contains("Alex"))
        XCTAssertFalse(morning.contains(" Alex "))
        let afternoon = WelcomeGreetings.greeting(preferredName: "Alex", playful: "Playful", now: try date(hour: 14))
        let evening = WelcomeGreetings.greeting(preferredName: "Alex", playful: "Playful", now: try date(hour: 20))
        XCTAssertEqual(Set([morning, afternoon, evening]).count, 3)
        XCTAssertEqual(WelcomeGreetings.greeting(preferredName: nil, playful: "Playful"), "Playful")
        XCTAssertEqual(WelcomeGreetings.greeting(preferredName: "  ", playful: "Playful"), "Playful")
    }

    func testStarterLinesGoUnderWhatIsWritten() {
        XCTAssertEqual(PersonalizationValues.inserting("I work as …", into: ""), "I work as …")
        XCTAssertEqual(PersonalizationValues.inserting("Code first.", into: "Be brief."), "Be brief.\nCode first.")
        XCTAssertEqual(PersonalizationValues.inserting("Code first.", into: "Be brief.\n"), "Be brief.\nCode first.")
    }

    func testSampleAnswerFollowsLengthToneAndStructure() {
        var values = PersonalizationValues()
        values.length = .brief
        values.tone = .neutral
        let brief = PersonalizationSample.answer(values)
        values.length = .thorough
        values.structure = true
        let structured = PersonalizationSample.answer(values)
        values.structure = false
        let prose = PersonalizationSample.answer(values)
        XCTAssertLessThan(brief.count, structured.count)
        XCTAssertTrue(structured.contains("### "))
        XCTAssertTrue(structured.contains("\n- "))
        XCTAssertFalse(prose.contains("### "))
        XCTAssertFalse(prose.contains("\n- "))
    }

    func testEachToneUsesItsOwnEmojiFamilyOnly() {
        var values = PersonalizationValues()
        values.length = .balanced
        values.emoji = true
        values.tone = .playful
        let playful = PersonalizationSample.answer(values)
        XCTAssertTrue(playful.contains("🍝"))
        XCTAssertFalse(playful.contains("✨"))
        values.tone = .warm
        let warm = PersonalizationSample.answer(values)
        XCTAssertTrue(warm.contains("✨"))
        XCTAssertFalse(warm.contains("🍝"))
        values.tone = .neutral
        let neutral = PersonalizationSample.answer(values)
        XCTAssertFalse(neutral.contains("🍝") || neutral.contains("✨"))
        values.emoji = false
        values.tone = .playful
        XCTAssertFalse(PersonalizationSample.answer(values).contains("🍝"))
    }

    func testTheLanguageListKeepsAStoredTagThatIsNotInTheCatalog() {
        XCTAssertEqual(AnswerLanguageCatalog.options(including: "auto"), AnswerLanguageCatalog.tags)
        XCTAssertEqual(AnswerLanguageCatalog.options(including: "sv").last, "sv")
        XCTAssertEqual(AnswerLanguageCatalog.options(including: "de"), AnswerLanguageCatalog.tags)
    }
}

final class OnboardingSummaryTests: XCTestCase {
    func testRowsSayWhatIsSetUpAndWhatWasLeftOpen() {
        var values = PersonalizationValues()
        values.length = .balanced
        values.tone = .playful
        let rows = OnboardingSummary.rows(settings: nil, providerName: nil, connectorTitles: ["GitHub", "Slack"], disabledTools: [], values: values)
        XCTAssertEqual(rows.map(\.step), [.model, .bring, .connectors, .tools, .style, .about])
        XCTAssertEqual(rows.map(\.isConfigured), [false, false, true, true, true, false])
        XCTAssertEqual(rows[2].value, "GitHub, Slack")
        XCTAssertEqual(rows[3].value, "All on")
        XCTAssertTrue(rows[4].value.contains(AnswerLength.balanced.label))
        XCTAssertTrue(rows[4].value.contains(AnswerTone.playful.label))
    }

    func testManyConnectorsAreCounted() {
        let rows = OnboardingSummary.rows(
            settings: nil, providerName: nil, connectorTitles: ["A", "B", "C", "D", "E"], disabledTools: [], values: PersonalizationValues()
        )
        XCTAssertTrue(rows[2].value.contains("A, B, C"))
        XCTAssertTrue(rows[2].value.contains("2"))
    }

    func testWrittenTextCountsAsAboutYou() {
        var values = PersonalizationValues()
        values.responseInstructions = "Skip the preamble."
        let rows = OnboardingSummary.rows(settings: nil, providerName: nil, connectorTitles: [], disabledTools: [], values: values)
        XCTAssertTrue(rows[5].isConfigured)
    }

    func testBroughtAlongNamesWhatAnImportKept() {
        let outcome = ImportOutcome(
            app: .chatgpt, profileKept: true,
            counts: ImportCounts(memories: 5, projects: 3, files: 0, chats: 0), learningChats: nil
        )
        let rows = OnboardingSummary.rows(
            settings: nil, providerName: nil, connectorTitles: [], disabledTools: [], values: PersonalizationValues(), imported: outcome
        )
        XCTAssertEqual(rows[1].step, .bring)
        XCTAssertTrue(rows[1].isConfigured)
        XCTAssertTrue(rows[1].value.contains("5"))
        XCTAssertTrue(rows[1].value.contains("3"))
        XCTAssertTrue(rows[1].value.contains("ChatGPT"))
        XCTAssertFalse(rows[1].value.contains("0 chats"))
    }

    func testSwitchedOffToolsAreCounted() {
        let rows = OnboardingSummary.rows(
            settings: nil, providerName: nil, connectorTitles: [], disabledTools: ["create_presentation", "run_analysis"], values: PersonalizationValues()
        )
        XCTAssertEqual(rows[3].step, .tools)
        XCTAssertTrue(rows[3].value.hasPrefix("2 off"))
    }
}

final class LocalServerDiscoveryTests: XCTestCase {
    private static let discoveryJSON = Data("""
    {"servers":[
      {"kind":"lmstudio","name":"LM Studio","baseUrl":"http://localhost:1234/v1","always":true,"status":"running",
       "models":["acme/model-a","acme/model-b"],"contextTokens":163840,"configuredProviderId":"lmstudio"},
      {"kind":"ollama","name":"Ollama","baseUrl":"http://localhost:11434/v1","always":true,"status":"not-running","models":[]},
      {"kind":"vllm","name":"vLLM","baseUrl":"http://127.0.0.1:8000/v1","always":false,"status":"running-no-models","models":[]},
      {"kind":"generic","name":"Local server (:8080)","baseUrl":"http://127.0.0.1:8080/v1","always":false,"status":"running","models":["acme/model-c"]}
    ]}
    """.utf8)

    private func decode() throws -> [DiscoveredLocalServer] {
        try JSONDecoder().decode(LocalServerDiscovery.self, from: Self.discoveryJSON).servers
    }

    private func settings(slots: [CustomProviderSlot] = []) throws -> AppSettings {
        let json = """
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
         "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
         "maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,
         "cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,
         "sessionPath":"","maxContextMessages":80,"skillsEnabled":true}
        """
        var settings = try JSONDecoder().decode(AppSettings.self, from: Data(json.utf8))
        settings.customProviders = slots
        return settings
    }

    func testTheDiscoveryAnswerKeepsOrderAndFields() throws {
        let servers = try decode()
        XCTAssertEqual(servers.map(\.kind), ["lmstudio", "ollama", "vllm", "generic"])
        XCTAssertEqual(servers.map(\.status), [.running, .notRunning, .runningNoModels, .running])
        XCTAssertEqual(servers[0].contextTokens, 163_840)
        XCTAssertEqual(servers[0].configuredProviderId, "lmstudio")
        XCTAssertNil(servers[1].contextTokens)
        XCTAssertEqual(servers.filter(\.always).map(\.kind), ["lmstudio", "ollama"])
    }

    func testTheModelStepFeaturesLMStudioThenOllamaAndOnlyTwoCloudSignIns() throws {
        let found = try JSONDecoder().decode(LocalServerDiscovery.self, from: Data("""
        {"servers":[
          {"kind":"generic","name":"Local server","baseUrl":"http://127.0.0.1:8080/v1","always":false,"status":"running","models":[]},
          {"kind":"ollama","name":"Ollama","baseUrl":"http://localhost:11434/v1","always":true,"status":"not-running","models":[]},
          {"kind":"vllm","name":"vLLM","baseUrl":"http://127.0.0.1:8000/v1","always":false,"status":"running","models":[]},
          {"kind":"lmstudio","name":"LM Studio","baseUrl":"http://localhost:1234/v1","always":true,"status":"not-running","models":[]}
        ]}
        """.utf8)).servers
        XCTAssertEqual(OnboardingFeatured.local(found).map(\.kind), ["lmstudio", "ollama", "generic", "vllm"])

        func provider(_ id: String, signIn: String? = nil) -> ProviderInfo {
            var info = ProviderInfo(
                id: id, name: id, description: "", isLocal: false, requiresApiKey: signIn == nil, defaultBaseUrl: "",
                docsUrl: nil, isActive: false
            )
            info.signIn = signIn
            return info
        }
        let catalog = [provider("anthropic"), provider("openai"), provider("openrouter"), provider("chatgpt", signIn: chatgptPlanSignInKind), provider("gemini")]
        XCTAssertEqual(OnboardingFeatured.cloud(catalog).map(\.id), ["chatgpt", "openrouter"])
        XCTAssertEqual(OnboardingFeatured.cloud([provider("anthropic")]).map(\.id), [], "nothing else fills the column")
    }

    func testAnUnknownStatusReadsAsNotRunning() throws {
        let body = Data(#"{"servers":[{"kind":"jan","name":"Jan","baseUrl":"http://127.0.0.1:1337/v1","always":false,"status":"warming","models":[]}]}"#.utf8)
        let servers = try JSONDecoder().decode(LocalServerDiscovery.self, from: body).servers
        XCTAssertEqual(LocalServerRowState(servers[0]), .notRunning)
    }

    func testRowsReadAsRunningNeedingAModelOrNotRunning() throws {
        let states = try decode().map(LocalServerRowState.init)
        XCTAssertEqual(states[0], .running(modelCount: 2, firstModel: "acme/model-a", contextTokens: 163_840))
        XCTAssertEqual(states[1], .notRunning)
        XCTAssertEqual(states[2], .needsModel)
        XCTAssertEqual(states.map(\.canBeUsed), [true, false, false, true])
    }

    func testAConfiguredServerIsSelectedAsIs() throws {
        let plan = LocalServerUsePlan.make(for: try decode()[0], settings: try settings())
        XCTAssertEqual(plan, .select(providerId: "lmstudio"))
    }

    func testAnUnconfiguredBuiltInServerMovesTheProviderToItsAddress() throws {
        let body = Data(#"{"servers":[{"kind":"ollama","name":"Ollama","baseUrl":"http://localhost:11500/v1","always":true,"status":"running","models":["acme/model-a"]}]}"#.utf8)
        let server = try JSONDecoder().decode(LocalServerDiscovery.self, from: body).servers[0]
        XCTAssertEqual(
            LocalServerUsePlan.make(for: server, settings: try settings()),
            .pointBuiltIn(providerId: "ollama", baseUrl: "http://localhost:11500/v1")
        )
    }

    func testLlamaCppIsABuiltInProviderWhoseAddressLivesInTheCatalogMap() throws {
        let body = Data(#"{"servers":[{"kind":"llamacpp","name":"llama.cpp","baseUrl":"http://127.0.0.1:8081/v1","always":false,"status":"running","models":["acme/model-a"]}]}"#.utf8)
        let server = try JSONDecoder().decode(LocalServerDiscovery.self, from: body).servers[0]
        XCTAssertEqual(
            LocalServerUsePlan.make(for: server, settings: try settings()),
            .pointBuiltIn(providerId: "llamacpp", baseUrl: "http://127.0.0.1:8081/v1")
        )
        XCTAssertEqual(LocalServerUsePlan.baseUrlSetting(forProvider: "lmstudio"), "lmStudioBaseUrl")
        XCTAssertEqual(LocalServerUsePlan.baseUrlSetting(forProvider: "ollama"), "ollamaBaseUrl")
        XCTAssertEqual(LocalServerUsePlan.baseUrlSetting(forProvider: "llamacpp"), "map:providerBaseUrls:llamacpp")
        var stored = try settings()
        stored.setTextValue("http://127.0.0.1:8081/v1", forSetting: LocalServerUsePlan.baseUrlSetting(forProvider: "llamacpp"))
        XCTAssertEqual(stored.providerBaseUrls["llamacpp"], "http://127.0.0.1:8081/v1")
    }

    func testAnotherServerBecomesACustomSlotUnlessOneAlreadyHasItsAddress() throws {
        let generic = try decode()[3]
        XCTAssertEqual(
            LocalServerUsePlan.make(for: generic, settings: try settings()),
            .addSlot(name: "Local server (:8080)", baseUrl: "http://127.0.0.1:8080/v1")
        )
        let saved = CustomProviderSlot(id: "slot-1", name: "Mine", baseUrl: "http://localhost:8080/v1/")
        XCTAssertEqual(
            LocalServerUsePlan.make(for: generic, settings: try settings(slots: [saved])),
            .select(providerId: "custom:slot-1")
        )
    }

    func testServerAddressesCompareWithoutSlashOrLocalhostSpelling() {
        XCTAssertEqual(
            LocalServerUsePlan.normalized("http://localhost:1235/v1/"),
            LocalServerUsePlan.normalized("http://127.0.0.1:1235/v1")
        )
    }

    func testTheCustomServerAddressNeedsAnHTTPHost() {
        XCTAssertEqual(CustomServerURL.validated("  http://192.168.1.20:8000/v1 "), "http://192.168.1.20:8000/v1")
        XCTAssertEqual(CustomServerURL.validated("https://gateway.example.test/v1"), "https://gateway.example.test/v1")
        XCTAssertNil(CustomServerURL.validated(""))
        XCTAssertNil(CustomServerURL.validated("192.168.1.20:8000"))
        XCTAssertNil(CustomServerURL.validated("ftp://files.example.test/v1"))
        XCTAssertNil(CustomServerURL.validated("http://"))
        XCTAssertNil(CustomServerURL.validated("http://exa mple.test"))
        XCTAssertEqual(CustomServerURL.defaultName(for: "https://gateway.example.test/v1"), "gateway.example.test")
    }
}
