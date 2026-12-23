import XCTest
@testable import Mokun

@MainActor
final class LocalModelSetupTests: XCTestCase {
    private typealias Fixtures = LocalModelFixtures
    private let id = "acme/Heron:Q6_K"

    private func opened(_ setup: LocalModelSetup) async throws -> (LocalModelSetupViewModel, LocalModelsFake) {
        let fake = LocalModelsFake()
        fake.setup = setup
        let versions = [("Q4_K_M", 4, 30, "fits"), ("Q6_K", 6, 45, "fits"), ("Q8_0", 8, 61, "tooLarge")]
            .map { Fixtures.version($0.0, bits: $0.1, bytes: $0.2 * 1_000_000_000, fit: $0.3) }
        fake.measured = try Fixtures.repository("acme/Heron", versions: versions)
        let model = LocalModelSetupViewModel(id: id)
        model.open(fake)
        await model.waitUntilIdle()
        return (model, fake)
    }

    func testOpensWithWhatIsSavedAndTheVersionsThatRunHere() async throws {
        let (model, _) = try await opened(try Fixtures.setup(choices: #"{"contextTokens":65536}"#))
        XCTAssertEqual(model.choices.contextTokens, 65_536)
        XCTAssertFalse(model.isChanged)
        XCTAssertEqual(model.versions.map(\.version), ["Q4_K_M", "Q6_K"])
        XCTAssertEqual(model.selectedVersion, "Q6_K")
    }

    func testAChoiceIsSavedAndDiscardGoesBackToWhatWasSaved() async throws {
        let (model, fake) = try await opened(try Fixtures.setup())
        model.choices.cacheBits = 8
        XCTAssertTrue(model.isChanged)
        model.discard()
        XCTAssertFalse(model.isChanged)
        model.choices.cacheBits = 8
        let isSaved = await model.apply(fake)
        XCTAssertTrue(isSaved)
        XCTAssertEqual(fake.customized, LocalModelChoices(cacheBits: 8))
        XCTAssertFalse(model.isChanged)
        XCTAssertFalse(fake.calls.contains { $0.hasPrefix("download") })
    }

    func testAnotherVersionIsWorkedOutByItsSizeAndThenDownloaded() async throws {
        let (model, fake) = try await opened(try Fixtures.setup())
        model.choose(model.versions[0])
        model.work(fake)
        await model.waitUntilIdle()
        XCTAssertEqual(fake.calls.last, "setup \(id) 30000000000")
        _ = await model.apply(fake)
        XCTAssertEqual(fake.calls.suffix(2), ["customize acme/Heron:Q4_K_M", "download acme/Heron:Q4_K_M"])
    }

    func testARefusalStaysOnThePageWithTheChoices() async throws {
        let (model, fake) = try await opened(try Fixtures.setup())
        model.choices.startOptions = "--port 1"
        fake.refusal = .refused
        let isSaved = await model.apply(fake)
        XCTAssertFalse(isSaved)
        XCTAssertEqual(model.errorMessage, LocalModelText.refusal(LocalModelsRefusal.refused))
        XCTAssertTrue(model.isChanged)
    }

    func testTheVerdictFollowsMemoryAndDownload() async throws {
        let (fits, _) = try await opened(try Fixtures.setup())
        XCTAssertFalse(fits.isTooLarge)
        let (over, _) = try await opened(try Fixtures.setup(conversationMiB: 30_000))
        XCTAssertTrue(over.isTooLarge)
        XCTAssertTrue(LocalModelSetupVerdict.make(nil, isTooLarge: true).isDoubtful)
        XCTAssertNotEqual(LocalModelSetupVerdict.make(fits.versions[0], isTooLarge: false), .make(nil, isTooLarge: false))
    }

    func testTheSliderCoversTheRangeInWholeSteps() throws {
        let setup = try Fixtures.setup()
        for tokens in [32_768, 65_536, 131_072, 262_144] {
            XCTAssertEqual(LocalModelSetupText.tokens(at: LocalModelSetupText.position(tokens), in: setup), tokens)
        }
        XCTAssertEqual(LocalModelSetupText.tokens(at: 0, in: setup), 32_768)
        XCTAssertEqual(LocalModelSetupText.tokens(at: 99, in: setup), 262_144)
    }

    func testMenusOfferTheChosenValueToo() throws {
        XCTAssertEqual(LocalModelSetupText.idleSteps(try Fixtures.setup(choices: #"{"idleMinutes":7}"#)), [5, 7, 10, 30, 60, 240, 0])
        XCTAssertEqual(LocalModelSetupText.layerSteps(48, chosen: 30), [nil, 36, 30, 24, 12, 0])
        XCTAssertTrue(LocalModelSetupText.temperatureSteps(0.65).contains(0.65))
    }

    /// The settings are saved as a whole; a field the Mac does not know would be lost.
    func testSettingsKeepEveryChoice() throws {
        let json = #"{"engineFile":"/opt/example/llama-server","modelsDir":"/models","models":{"acme/Heron:Q6_K":{"contextTokens":65536,"tableOnDisk":false,"idleMinutes":0,"temperature":0.4,"gpuLayers":24,"cacheBits":8,"images":false,"startOptions":"--ubatch-size 1024"}}}"#
        let choices: LocalEngineChoices = try Fixtures.decode(json)
        let written = try JSONSerialization.jsonObject(with: JSONEncoder().encode(choices)) as? NSDictionary
        XCTAssertEqual(written, try JSONSerialization.jsonObject(with: Data(json.utf8)) as? NSDictionary)
    }

    func testWhatTheRuntimeSavedStaysInTheSettingsOnScreen() throws {
        let providers = ProvidersViewModel()
        providers.applyLoadedSettings(try Fixtures.decode("""
        {"themeId":"system","maxContextTokens":32000,"autoRefreshModels":true,"showTokenCounts":true,
         "requestTimeoutMs":60000,"maxRetries":2,"safetyBufferPercent":10,"maxTurns":40,
         "maxImageSizeMb":8,"defaultModel":"local","docSyncEnabled":false,"docSyncTech":"","mcpEnabled":true,
         "cavemanLevel":"off","toonOutput":"off","toonDelimiter":",","sessionAutoSave":true,
         "sessionPath":"","maxContextMessages":80,"skillsEnabled":true}
        """))
        providers.noteCustomized(id, LocalModelChoices(cacheBits: 8))
        XCTAssertEqual(providers.settings?.localEngine?.models?[id]?.cacheBits, 8)
        providers.noteCustomized(id, LocalModelChoices())
        XCTAssertNil(providers.settings?.localEngine?.models?[id])
    }
}
