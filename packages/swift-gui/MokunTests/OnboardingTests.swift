import SwiftUI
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

    func testTheFrameFromBeforeOnboardingOutlivesAQuit() throws {
        let suite = "onboarding-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let before = CGRect(x: 0, y: 48, width: 1440, height: 900)
        let fixed = CGRect(x: 220, y: 185, width: 1000, height: 680)
        XCTAssertEqual(OnboardingReturnFrame.remember(before, defaults: defaults), before)
        // Next launch: macOS restored the fixed frame and onboarding fixes the window once more.
        XCTAssertEqual(OnboardingReturnFrame.remember(fixed, defaults: defaults), before)
        XCTAssertEqual(OnboardingReturnFrame.read(defaults: defaults), before)
        OnboardingReturnFrame.forget(defaults: defaults)
        XCTAssertNil(OnboardingReturnFrame.read(defaults: defaults))
        XCTAssertEqual(OnboardingReturnFrame.remember(fixed, defaults: defaults), fixed)
    }

    func testAnEmptyReturnFrameIsNoFrame() throws {
        let suite = "onboarding-tests-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set("{{0, 0}, {0, 0}}", forKey: MokunDefaultsKey.onboardingReturnFrame)
        XCTAssertNil(OnboardingReturnFrame.read(defaults: defaults))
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
        XCTAssertEqual(OnboardingStep.bring.next, .connect)
        XCTAssertEqual(OnboardingStep.connect.next, .you)
        XCTAssertEqual(OnboardingStep.you.next, .terminal)
        XCTAssertEqual(OnboardingStep.terminal.next, .ready)
        XCTAssertNil(OnboardingStep.ready.next)
        XCTAssertEqual(OnboardingStep.allCases.filter(\.canSkip), [.model, .bring, .connect, .you, .terminal])
        XCTAssertEqual(OnboardingStep.allCases.map(\.rawValue), Array(0..<7))
    }

    func testTheButtonTurnsToContinueOnceAStepHasSomethingChosen() {
        var progress = OnboardingProgress()
        for step in [OnboardingStep.model, .bring, .connect, .you, .terminal] { XCTAssertFalse(progress.isSatisfied(step), "\(step)") }
        progress.hasModel = true
        XCTAssertTrue(progress.isSatisfied(.model))
        progress.imported = true
        XCTAssertTrue(progress.isSatisfied(.bring))
        progress.changedLargeTools = true
        XCTAssertTrue(progress.isSatisfied(.connect))
        progress.changedLargeTools = false
        progress.connectedAnApp = true
        XCTAssertTrue(progress.isSatisfied(.connect))
        progress.values.tone = .warm
        XCTAssertTrue(progress.isSatisfied(.you))
        XCTAssertFalse(OnboardingProgress(values: PersonalizationValues()).isSatisfied(.you))
        var written = OnboardingProgress()
        written.values.aboutUser = "I run a small bakery."
        XCTAssertTrue(written.isSatisfied(.you))
    }

    func testOnlyTheLaterStepsCarryAHint() {
        XCTAssertNil(OnboardingStep.welcome.hint)
        XCTAssertNil(OnboardingStep.ready.hint)
        for step in [OnboardingStep.model, .bring, .connect, .you, .terminal] { XCTAssertNotNil(step.hint, "\(step)") }
    }

    func testTheWindowKeepsItsDesignSizeAndStaysInsideTheScreen() {
        let roomy = CGRect(x: 0, y: 25, width: 1728, height: 1050)
        XCTAssertEqual(OnboardingWindowSpec.contentSize(in: roomy), OnboardingWindowSpec.size)
        let tight = CGRect(x: 0, y: 0, width: 900, height: 620)
        XCTAssertEqual(OnboardingWindowSpec.contentSize(in: tight), CGSize(width: 900, height: 620))
        let frame = OnboardingWindowSpec.centered(CGSize(width: 1000, height: 700), in: roomy)
        XCTAssertEqual(frame.midX, roomy.midX)
        XCTAssertEqual(frame.midY, roomy.midY)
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
    }

    func testTheWireFieldsDecode() throws {
        let extra = """
        ,"answerLength":"thorough","answerTone":"warm","answerStructure":true,"answerEmoji":false,
        "answerLanguage":"de","aboutUser":"Designer","responseInstructions":"Code first"
        """
        let values = PersonalizationValues(settings: try settings(extra: extra))
        XCTAssertEqual(values.length, .thorough)
        XCTAssertEqual(values.tone, .warm)
        XCTAssertEqual(values.structure, true)
        XCTAssertEqual(values.emoji, false)
        XCTAssertEqual(values.language, "de")
        XCTAssertEqual(values.aboutUser, "Designer")
        XCTAssertEqual(values.responseInstructions, "Code first")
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
    private func rows(
        connectors: [String] = [], disabled: [String] = [], values: PersonalizationValues = PersonalizationValues(),
        imported: ImportOutcome? = nil
    ) -> [OnboardingSummaryRow] {
        OnboardingSummary.rows(
            settings: nil, providerName: nil, connectorTitles: connectors, disabledTools: disabled, values: values, imported: imported
        )
    }

    func testTheRowsSayWhatIsSetUpAndWhatWasLeftOpen() {
        var values = PersonalizationValues()
        values.length = .balanced
        values.tone = .playful
        let summary = rows(connectors: ["GitHub", "Slack"], values: values)
        XCTAssertEqual(summary.map(\.step), [.model, .bring, .connect, .you, .terminal])
        XCTAssertEqual(summary.map(\.isConfigured), [false, false, true, true, false])
        XCTAssertEqual(summary[2].value, "GitHub, Slack")
        XCTAssertTrue(summary[3].value.contains(AnswerLength.balanced.label))
        XCTAssertTrue(summary[3].value.contains(AnswerTone.playful.label))
        XCTAssertFalse(summary[3].value.contains("About you"))
    }

    func testAppsAndToolsReadAsOneRow() {
        XCTAssertFalse(rows()[2].isConfigured)
        let both = rows(connectors: ["GitHub"], disabled: ["create_presentation", "run_analysis"])[2]
        XCTAssertTrue(both.value.hasPrefix("GitHub · 2"))
        let toolsOnly = rows(disabled: ["run_analysis"])[2]
        XCTAssertTrue(toolsOnly.isConfigured)
        XCTAssertTrue(toolsOnly.value.hasPrefix("1"))
    }

    func testManyConnectorsAreCounted() {
        let value = rows(connectors: ["A", "B", "C", "D", "E"])[2].value
        XCTAssertTrue(value.contains("A, B, C"))
        XCTAssertTrue(value.contains("2"))
    }

    func testWrittenTextCountsAsAboutYou() {
        var values = PersonalizationValues()
        values.responseInstructions = "Skip the preamble."
        let you = rows(values: values)[3]
        XCTAssertTrue(you.isConfigured)
        XCTAssertFalse(rows()[3].isConfigured)
    }

    func testBroughtAlongNamesWhatAnImportKept() {
        let outcome = ImportOutcome(
            app: .chatgpt, profileKept: true,
            counts: ImportCounts(memories: 5, projects: 3, files: 0, chats: 0), learningChats: nil
        )
        let brought = rows(imported: outcome)[1]
        XCTAssertEqual(brought.step, .bring)
        XCTAssertTrue(brought.isConfigured)
        XCTAssertTrue(brought.value.contains("5"))
        XCTAssertTrue(brought.value.contains("3"))
        XCTAssertTrue(brought.value.contains("ChatGPT"))
        XCTAssertFalse(brought.value.contains("0 chats"))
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

    func testTheHeroIsTheFirstRunningServerAndNothingElse() throws {
        let servers = try decode()
        XCTAssertEqual(OnboardingFeatured.hero(servers)?.kind, "lmstudio")
        XCTAssertEqual(OnboardingFeatured.hero(Array(servers.dropFirst()))?.kind, "generic", "a server without models is no hero")
        XCTAssertNil(OnboardingFeatured.hero(Array(servers[1...2])))
        XCTAssertNil(OnboardingFeatured.hero([]))
    }

    func testRunningTextNamesModelAndContext() {
        XCTAssertEqual(
            OnboardingFeatured.runningText(count: 1, firstModel: "acme/model-a", context: 131_072),
            "Running · acme/model-a · 131k context"
        )
        XCTAssertTrue(OnboardingFeatured.runningText(count: 3, firstModel: "x", context: nil).contains("3"))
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

/// Opt-in renders of every onboarding step at its fixed 1000x680 size, light and dark, plus the Settings
/// import sheet. Skipped unless the runner gets `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`. All content is invented.
@MainActor
final class OnboardingSnapshotTests: XCTestCase {
    private static let settingsJSON = """
    {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
     "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
     "maxImageSizeMb":8,"defaultModel":"%MODEL%","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,
     "cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,
     "sessionPath":"","maxContextMessages":80,"skillsEnabled":true,"provider":"%PROVIDER%"%EXTRA%}
    """

    private static let providersJSON = """
    [{"id":"chatgpt","name":"ChatGPT","description":"Your Plus or Pro plan, no API key","isLocal":false,"requiresApiKey":false,"defaultBaseUrl":"","docsUrl":null,"isActive":false,"signIn":"chatgpt-plan"},
     {"id":"openrouter","name":"OpenRouter","description":"One key for hundreds of models","isLocal":false,"requiresApiKey":true,"defaultBaseUrl":"https://router.example.test/v1","docsUrl":null,"isActive":false},
     {"id":"anthropic","name":"Anthropic","description":"Claude models by API key","isLocal":false,"requiresApiKey":true,"defaultBaseUrl":"https://claude.example.test","docsUrl":null,"isActive":false},
     {"id":"openai","name":"OpenAI","description":"GPT models by API key","isLocal":false,"requiresApiKey":true,"defaultBaseUrl":"https://gpt.example.test/v1","docsUrl":null,"isActive":false},
     {"id":"mistral","name":"Mistral","description":"European models by API key","isLocal":false,"requiresApiKey":true,"defaultBaseUrl":"https://mist.example.test/v1","docsUrl":null,"isActive":false},
     {"id":"groq","name":"Groq","description":"Fast inference by API key","isLocal":false,"requiresApiKey":true,"defaultBaseUrl":"https://fast.example.test/v1","docsUrl":null,"isActive":false},
     {"id":"lmstudio","name":"LM Studio","description":"Models on this Mac","isLocal":true,"requiresApiKey":false,"defaultBaseUrl":"http://localhost:1234/v1","docsUrl":"https://lmstudio.example.test","isActive":false},
     {"id":"ollama","name":"Ollama","description":"Models on this Mac","isLocal":true,"requiresApiKey":false,"defaultBaseUrl":"http://localhost:11434/v1","docsUrl":"https://ollama.example.test","isActive":false}]
    """

    private static let discoveryJSON = """
    {"servers":[
      {"kind":"lmstudio","name":"LM Studio","baseUrl":"http://localhost:1234/v1","always":true,"status":"running",
       "models":["harbor-35b-a3b"],"contextTokens":131072,"configuredProviderId":"lmstudio"},
      {"kind":"ollama","name":"Ollama","baseUrl":"http://localhost:11434/v1","always":true,"status":"not-running","models":[]}
    ]}
    """

    /// The two servers that are always listed, both off: the longest local column.
    private static let stoppedServersJSON = """
    {"servers":[
      {"kind":"lmstudio","name":"LM Studio","baseUrl":"http://localhost:1234/v1","always":true,"status":"not-running","models":[]},
      {"kind":"ollama","name":"Ollama","baseUrl":"http://localhost:11434/v1","always":true,"status":"not-running","models":[]}
    ]}
    """

    private static let connectors: [(id: String, title: String, subtitle: String, symbol: String)] = [
        ("tideboard", "Tideboard", "Issues, pull requests, code", "square.stack.3d.up"),
        ("lanternchat", "Lantern Chat", "Channels and messages", "bubble.left.and.bubble.right"),
        ("pocketnotes", "Pocketnotes", "Pages and databases", "doc.text"),
        ("driftfiles", "Driftfiles", "Docs, sheets, slides", "folder"),
        ("cargoissues", "Cargo Issues", "Issues and projects", "checklist"),
        ("sketchbook", "Sketchbook", "Frames and comments", "pencil.and.outline")
    ]

    private func outputDirectory() throws -> URL {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }

    private func settings(provider: String, model: String = "", extra: String = "") throws -> AppSettings {
        let json = Self.settingsJSON
            .replacingOccurrences(of: "%PROVIDER%", with: provider)
            .replacingOccurrences(of: "%MODEL%", with: model)
            .replacingOccurrences(of: "%EXTRA%", with: extra)
        return try JSONDecoder().decode(AppSettings.self, from: Data(json.utf8))
    }

    private final class ToolReader: ActiveToolCatalogReading {
        let catalog: ActiveToolCatalog
        init(catalog: ActiveToolCatalog) { self.catalog = catalog }
        func chatToolCatalog() async throws -> ActiveToolCatalog { catalog }
    }

    /// A model that has what the runtime would have loaded for this step.
    private func seededModel(_ step: OnboardingStep, configured: Bool) async throws -> OnboardingViewModel {
        let api = MokunAPIService.shared
        let model = OnboardingViewModel(terminalCommand: TerminalCommandModel(service: StubTerminalCommand(configured ? .on : .off)))
        model.link = .ready
        api.cachedProviderCatalog = try JSONDecoder().decode([ProviderInfo].self, from: Data(Self.providersJSON.utf8))
        api.cachedSettings = configured
            ? try settings(
                provider: "lmstudio", model: "harbor-35b-a3b",
                extra: #","answerLength":"balanced","answerTone":"warm","aboutUser":"I run a small bakery.","chatDisabledTools":["word_tool","office_edits_tool"]"#
            )
            : try settings(provider: "")
        model.localServers.apply(try JSONDecoder().decode(LocalServerDiscovery.self, from: Data(Self.discoveryJSON.utf8)))
        model.connectors.catalog = try Self.connectors.map { item in
            let json = """
            {"id":"\(item.id)","name":"\(item.id)","title":"\(item.title)","subtitle":"\(item.subtitle)","vendor":"Example","kind":"remote",
             "auth":"oauth","systemImage":"\(item.symbol)","docsUrl":"https://\(item.id).example.test","defaultScope":"global",
             "json":"{\\"mcpServers\\":{\\"\(item.id)\\":{\\"url\\":\\"https://mcp.\(item.id).example.test/mcp\\"}}}","iconSvg":"",
             "installed":\((step == .connect || step == .ready) && item.id == "tideboard")}
            """
            return try JSONDecoder().decode(McpConnectorCatalogEntry.self, from: Data(json.utf8))
        }
        if step == .connect || step == .ready {
            let server = #"{"name":"tideboard","transport":"http","enabled":true,"url":"https://mcp.tideboard.example.test/mcp"}"#
            model.connectors.servers = [try JSONDecoder().decode(McpServerInfo.self, from: Data(server.utf8))]
        }
        let group = { (id: String, label: String) in ActiveToolGroup(id: id, label: label, tools: [ActiveTool(name: "\(id)_tool", tokens: 4_000, active: !(configured && ["word", "office_edits"].contains(id)))]) }
        let groups = [group("word", "Word"), group("spreadsheets", "Excel"), group("presentations", "PowerPoint"),
                      group("office_edits", "Edit Office files"), group("whiteboards", "Whiteboards"), group("browser", "Browser control")]
        model.activeTools.load(ToolReader(catalog: ActiveToolCatalog(groups: groups, onboarding: groups)))
        if configured {
            model.importCommitted(
                ImportOutcome(app: .chatgpt, profileKept: true, counts: ImportCounts(memories: 214, projects: 3, files: 0, chats: 0), learningChats: nil),
                apiService: api
            )
        }
        try await Task.sleep(for: .milliseconds(150))
        if step == .you, !configured {
            var values = PersonalizationValues()
            values.preferredName = "Mara"
            values.length = .balanced
            values.tone = .warm
            values.aboutUser = "I run a small bakery and write in German and English."
            model.update(values, apiService: api)
        }
        if step == .connect {
            for group in groups.suffix(3) where group.id != "whiteboards" { model.switchToolGroup(group, on: false, apiService: api) }
        }
        model.go(to: step)
        return model
    }

    private func render(_ name: String, to dir: URL, size: CGSize, appState: MokunAppState = MokunAppState(), @ViewBuilder content: () -> some View) async throws {
        let view = content()
        for scheme in [ColorScheme.light, .dark] {
            let host = NSHostingView(rootView: view
                .environment(MokunAPIService.shared)
                .environment(appState)
                .environment(RuntimeManager())
                .environment(RecentProjectsStore())
                .environment(ChatProjectStore())
                .environment(\.colorScheme, scheme)
                .frame(width: size.width, height: size.height)
                .shellWindowBackground())
            host.appearance = NSAppearance(named: scheme == .dark ? .darkAqua : .aqua)
            host.frame = NSRect(origin: .zero, size: size)
            let window = NSWindow(contentRect: host.frame, styleMask: [.titled], backing: .buffered, defer: false)
            window.appearance = host.appearance
            window.contentView = host
            window.orderFrontRegardless()
            window.makeFirstResponder(nil)
            try await Task.sleep(for: .milliseconds(1_500))
            appState.dismissToast()
            try await Task.sleep(for: .milliseconds(450))
            let rep = try XCTUnwrap(host.bitmapImageRepForCachingDisplay(in: host.bounds))
            host.cacheDisplay(in: host.bounds, to: rep)
            let png = try XCTUnwrap(rep.representation(using: .png, properties: [:]))
            try png.write(to: dir.appendingPathComponent("\(name)-\(scheme == .dark ? "dark" : "light").png"))
            window.orderOut(nil)
        }
    }

    func testRenderEveryStep() async throws {
        let dir = try outputDirectory()
        let api = MokunAPIService.shared
        let (savedSettings, savedCatalog) = (api.cachedSettings, api.cachedProviderCatalog)
        defer { (api.cachedSettings, api.cachedProviderCatalog) = (savedSettings, savedCatalog) }
        let names: [OnboardingStep: String] = [.welcome: "welcome", .model: "model", .bring: "bring", .connect: "connect", .you: "you", .terminal: "terminal", .ready: "ready"]
        for step in OnboardingStep.allCases {
            let model = try await seededModel(step, configured: step == .ready)
            try await render("onboarding-\(try XCTUnwrap(names[step]))", to: dir, size: OnboardingWindowSpec.size) {
                OnboardingView(previewModel: model)
            }
        }
    }

    func testRenderTheTerminalStepsOtherStates() async throws {
        let dir = try outputDirectory()
        let cases: [(name: String, status: TerminalCommandStatus, failure: TerminalCommandFailure?)] = [
            ("done", .on, nil), ("cancelled", .off, .cancelled), ("taken", .taken, nil)
        ]
        for item in cases {
            let service = StubTerminalCommand(item.status)
            service.failure = item.failure
            let model = OnboardingViewModel(terminalCommand: TerminalCommandModel(service: service))
            if item.failure != nil { model.terminalCommand.setEnabled(true) }
            model.go(to: .terminal)
            try await render("onboarding-terminal-\(item.name)", to: dir, size: OnboardingWindowSpec.size) { OnboardingView(previewModel: model) }
        }
        try await render("settings-terminal-row", to: dir, size: CGSize(width: 760, height: 120)) {
            TerminalCommandSettingsRow(model: TerminalCommandModel(service: StubTerminalCommand(.on))).padding(20)
        }
    }

    /// The model step with Mokun's own engine: its suggestion, beside a running server, on its way, and on a small Mac.
    func testRenderMokunsOwnEngine() async throws {
        let dir = try outputDirectory()
        let api = MokunAPIService.shared
        let (savedSettings, savedCatalog, savedState) = (api.cachedSettings, api.cachedProviderCatalog, api.currentState)
        defer { (api.cachedSettings, api.cachedProviderCatalog, api.currentState) = (savedSettings, savedCatalog, savedState) }
        let apps = #"[{"source":"lmstudio","models":4}]"#
        let ready = LocalModelFixtures.ready
        let loading = LocalModelFixtures.download(extra: #","secondsLeft":1130"#)
        let cases: [(name: String, step: OnboardingStep, server: Bool, status: LocalEngineStatus, library: LocalLibrary)] = [
            ("suggested", .model, false, try LocalModelFixtures.status(suggestions: ready), try LocalModelFixtures.library(otherApps: apps)),
            ("beside-server", .model, true, try LocalModelFixtures.status(suggestions: ready), try LocalModelFixtures.library(otherApps: apps)),
            ("downloading", .model, false, try LocalModelFixtures.status(downloads: [loading]), try LocalModelFixtures.library()),
            ("small-mac", .model, false, try LocalModelFixtures.status(suggestions: #"{"phase":"ready"}"#), try LocalModelFixtures.library(totalMiB: 8_192)),
            ("ready", .ready, false, try LocalModelFixtures.status(downloads: [loading]), try LocalModelFixtures.library())
        ]
        for item in cases {
            let model = try await seededModel(item.step, configured: false)
            if !item.server { model.localServers.apply(try LocalModelFixtures.decode(Self.stoppedServersJSON)) }
            var state = try PreviewFixtures.decodeAgentState()
            state.localEngine = item.status
            api.currentState = state
            let fake = LocalModelsFake()
            fake.library = item.library
            model.localModels.load(fake)
            await model.localModels.waitUntilIdle()
            try await render("onboarding-engine-\(item.name)", to: dir, size: OnboardingWindowSpec.size) { OnboardingView(previewModel: model) }
            guard item.name == "suggested" else { continue }
            try await render("onboarding-engine-all-providers", to: dir, size: OnboardingWindowSpec.size) {
                OnboardingModelStep(model: model, retry: {}, showsAllProviders: true)
                    .padding(.top, OnboardingMetrics.barHeight)
                    .padding(.bottom, OnboardingMetrics.footerHeight)
            }
        }
    }

    func testRenderTheSettingsImportSheet() async throws {
        let dir = try outputDirectory()
        try await render("import-sheet-chooser", to: dir, size: CGSize(width: 860, height: 680)) {
            ImportFlowSheet(isPresented: .constant(true), onImported: { _ in })
        }
    }
}
