import XCTest
@testable import Mokun

/// Invented models and sizes for the tests and snapshots of Mokun's own engine.
enum LocalModelFixtures {
    static func decode<T: Decodable>(_ json: String) throws -> T { try JSONDecoder().decode(T.self, from: Data(json.utf8)) }

    static let best = """
    {"id":"acme/Heron-35B-A3B-GGUF:UD-Q6_K_XL","repo":"acme/Heron-35B-A3B-GGUF","version":"UD-Q6_K_XL","name":"Heron 35B","quant":"Q6_K","bits":6,
     "downloadBytes":52000000000,"images":true,"license":"apache-2.0","contextTokens":131072,
     "memory":{"modelMiB":31744,"conversationMiB":7168,"tableMiB":20900},"tokensPerSecond":55,"tests":14}
    """
    static let smaller = """
    {"id":"acme/Wren-9B-GGUF:Q4_K_M","repo":"acme/Wren-9B-GGUF","version":"Q4_K_M","name":"Wren 9B","quant":"Q4_K_M","bits":4,
     "downloadBytes":6200000000,"images":false,"contextTokens":65536,
     "memory":{"modelMiB":6100,"conversationMiB":2048,"tableMiB":0},"tests":0}
    """

    static func download(_ phase: String = "running", extra: String = "") -> String {
        """
        {"id":"acme/Heron-35B-A3B-GGUF:UD-Q6_K_XL","name":"Heron 35B","maker":"heron-labs","quant":"Q6_K","phase":"\(phase)",
         "bytes":12000000000,"totalBytes":52000000000\(extra)}
        """
    }

    static func status(phase: String = "off", downloads: [String] = [], suggestions: String? = nil, extra: String = "") throws -> LocalEngineStatus {
        try decode(#"{"phase":"\#(phase)"\#(extra),"downloads":[\#(downloads.joined(separator: ","))]\#(suggestions.map { #","suggestions":\#($0)"# } ?? "")}"#)
    }

    static let ready = #"{"phase":"ready","complete":true,"best":\#(best),"smaller":\#(smaller)}"#

    static func model(_ id: String, name: String, source: String = "own", fit: String = "fits", bits: Int = 6, bytes: Int = 52_000_000_000) -> String {
        """
        {"id":"\(id)","name":"\(name)","maker":"\(name.split(separator: " ")[0].lowercased())-labs","file":"/Users/alice/.mokun/local-models/model.gguf","quant":"Q\(bits)_K","bits":\(bits),"sizeBytes":\(bytes),"images":true,"source":"\(source)","fit":"\(fit)",
         "contextTokens":131072,"memory":{"modelMiB":31744,"conversationMiB":7168,"tableMiB":0}}
        """
    }

    static func folder(_ path: String = "/Users/alice/.mokun/local-models", standard: Bool = true, downloads: Bool = true, freeBytes: Int = 212_000_000_000, models: Int = 0, connected: Bool = true) -> String {
        #"{"path":"\#(path)","standard":\#(standard),"downloads":\#(downloads),"connected":\#(connected),"freeBytes":\#(freeBytes),"models":\#(models)}"#
    }

    static func library(models: [String] = [], freeBytes: Int = 212_000_000_000, totalMiB: Int = 65_536, otherApps: String = "[]", folders: [String]? = nil, faster: String? = nil, savedBytes: Int = 0) throws -> LocalLibrary {
        try decode("""
        {"available":true,"computer":{"name":"Example Chip","totalMiB":\(totalMiB),"budgetMiB":53000},
         "folders":[\((folders ?? [folder(freeBytes: freeBytes)]).joined(separator: ","))],
         "otherApps":\(otherApps),"savedBytes":\(savedBytes),"models":[\(models.joined(separator: ","))]\(faster.map { #","faster":\#($0)"# } ?? "")}
        """)
    }

    static let faster = #"{"engines":[{"id":"splash","name":"Splash","url":"https://example.com/splash"}],"models":["Heron 35B","Wren 9B"]}"#

    static func result(_ repo: String, name: String, fit: String?, images: Bool = false, gated: Bool = false, packers: [String] = ["acme"], about: String? = nil) throws -> LocalSearchResult {
        let packings = packers.enumerated().map { index, packer in
            """
            {"repo":"\(index == 0 ? repo : "\(packer)/\(name)")","packer":"\(packer)","downloads":\(412_000 / (index + 1)),"likes":1240,"gated":\(gated),"updatedAt":"2026-11-02T08:00:00.000Z"}
            """
        }
        return try decode("""
        {"repo":"\(repo)","name":"\(name)","maker":"\(name.split(separator: " ")[0].lowercased())-labs","images":\(images),"tools":true,"thinking":\(images),
         "releasedAt":"2026-08","parameters":35000000000,"architecture":"heronmoe","contextTokens":262144,"license":"apache-2.0",
         "packings":[\(packings.joined(separator: ","))]\(about.map { #","description":"\#($0)""# } ?? "")\(fit.map { #","fit":"\#($0)""# } ?? "")}
        """)
    }

    static func version(_ label: String, bits: Int, bytes: Int, main: Bool = true, fit: String? = nil) -> String {
        let measured = fit.map { #","fit":"\#($0)","contextTokens":131072,"memory":{"modelMiB":\#(bytes / 1_048_576),"conversationMiB":4096,"tableMiB":0}"# } ?? ""
        return #"{"version":"\#(label)","quant":"\#(label)","bits":\#(bits),"main":\#(main),"downloadBytes":\#(bytes),"installed":false\#(measured)}"#
    }

    static func setup(choices: String = "{}", conversationMiB: Int = 7_168, tableMiB: Int = 0, refused: String? = nil) throws -> LocalModelSetup {
        try decode("""
        {"id":"acme/Heron:Q6_K","name":"Heron 35B","repo":"acme/Heron","version":"Q6_K","source":"own","choices":\(choices),
         "contextTokens":131072,"shortestTokens":32768,"trainedTokens":262144,
         "automatic":{"contextTokens":131072,"idleMinutes":30,"tableOnDisk":true},
         "need":{"fit":"fits","budgetMiB":53000,"modelMiB":31744,"tableMiB":\(tableMiB),"conversationMiB":\(conversationMiB),"longestTokens":262144},
         "wordTable":{"sizeMiB":20900,"onDisk":\(tableMiB == 0)},"layers":48,"images":true\(refused.map { #","refusedOption":"\#($0)""# } ?? "")}
        """)
    }

    static func repository(_ repo: String, versions: [String], recommended: String? = nil, gated: Bool = false) throws -> LocalRepository {
        try decode("""
        {"repo":"\(repo)","name":"Heron 35B","packer":"acme","gated":\(gated),"images":true,"trainedTokens":262144,
         "versions":[\(versions.joined(separator: ","))]\(recommended.map { #","recommended":"\#($0)""# } ?? "")}
        """)
    }
}

@MainActor
final class LocalModelsFake: LocalModelsServing {
    var library: LocalLibrary?
    var results: [LocalSearchResult] = []
    var makers: [HubMaker] = []
    var quick: LocalRepository?
    var measured: LocalRepository?
    var refusal: LocalModelsRefusal?
    var setup: LocalModelSetup?
    private(set) var customized: LocalModelChoices?
    private(set) var calls: [String] = []

    private func called(_ name: String) throws {
        calls.append(name)
        if let refusal { throw refusal }
    }

    func localLibrary() async throws -> LocalLibrary {
        try called("library")
        guard let library else { throw LocalModelsRefusal.unavailable }
        return library
    }
    func suggestLocalModel() async throws { try called("suggest") }
    func searchLocalModels(_ words: String) async throws -> [LocalSearchResult] {
        try called("search \(words)")
        return results
    }
    func modelMakers(_ ids: [String]) async throws -> [HubMaker] {
        try called("makers \(ids.joined(separator: " "))")
        return makers.filter { ids.contains($0.id) }
    }
    func localModelVersions(repo: String, measure: Bool) async throws -> LocalRepository {
        try called(measure ? "measure \(repo)" : "versions \(repo)")
        guard let answer = measure ? measured : quick else { throw LocalModelsRefusal.notFound }
        return answer
    }
    func downloadLocalModel(repo: String, version: String) async throws { try called("download \(repo):\(version)") }
    func actOnLocalModel(_ action: LocalModelAction, id: String) async throws { try called("\(action.rawValue) \(id)") }
    func unloadLocalModel() async throws { try called("unload") }
    func clearLocalEngineSaved() async throws { try called("clear saved") }
    func actOnHubAccount(_ action: HubAccountAction) async throws { try called(action.rawValue) }
    func localEngineLog() async throws -> String {
        try called("log")
        return ""
    }
    func localModelSetup(_ id: String, choices: LocalModelChoices?, downloadBytes: Double?) async throws -> LocalModelSetup {
        try called("setup \(id)\(downloadBytes.map { " \(Int($0))" } ?? "")")
        guard let setup else { throw LocalModelsRefusal.notFound }
        return setup
    }
    func customizeLocalModel(_ id: String, choices: LocalModelChoices) async throws {
        try called("customize \(id)")
        customized = choices
    }
    func useLocalModelFolder(_ path: String, as use: LocalModelFolderUse) async throws { try called("folder \(path) \(use.rawValue)") }
}

@MainActor
final class LocalModelsTests: XCTestCase {
    private typealias Fixtures = LocalModelFixtures

    private func offer(_ status: LocalEngineStatus?, _ library: LocalLibrary? = nil, arriving: LocalDownload? = nil, inUse: String? = nil, smaller: Bool = false) -> LocalModelOffer? {
        LocalModelOffer.make(status: status, library: library, arriving: arriving, inUse: inUse, prefersSmaller: smaller)
    }

    // MARK: - Offer

    func testNothingIsOfferedWithoutTheEngineOrBeforeTheFirstAnswer() throws {
        XCTAssertNil(offer(nil))
        XCTAssertNil(offer(try Fixtures.status()))
    }

    func testTheSuggestionLeadsAndTheSmallerOneOnRequest() throws {
        let status = try Fixtures.status(suggestions: Fixtures.ready)
        guard case .suggested(let best, isSmaller: false)? = offer(status) else { return XCTFail("no suggestion") }
        XCTAssertEqual(best.name, "Heron 35B")
        guard case .suggested(let smaller, isSmaller: true)? = offer(status, smaller: true) else { return XCTFail("no smaller one") }
        XCTAssertEqual(smaller.name, "Wren 9B")
    }

    func testAComputerWithoutAGoodModelAndASearchWithoutAnAnswer() throws {
        XCTAssertEqual(offer(try Fixtures.status(suggestions: #"{"phase":"ready"}"#)), LocalModelOffer.none)
        XCTAssertEqual(offer(try Fixtures.status(suggestions: #"{"phase":"failed"}"#)), .unreachable)
        XCTAssertEqual(offer(try Fixtures.status(suggestions: #"{"phase":"looking"}"#)), .looking)
    }

    func testADownloadComesBeforeModelsAndOwnModelsBeforeTheSuggestion() throws {
        let own = try Fixtures.library(models: [
            Fixtures.model("other/Finch:Q6_K", name: "Finch", source: "lmstudio"), Fixtures.model("acme/Heron:Q6_K", name: "Heron 35B")
        ])
        guard case .downloading? = offer(try Fixtures.status(downloads: [Fixtures.download()], suggestions: Fixtures.ready), own) else { return XCTFail("no download") }
        guard case .installed(let model, isInUse: true)? = offer(try Fixtures.status(suggestions: Fixtures.ready), own, inUse: "acme/Heron:Q6_K") else { return XCTFail("no model") }
        XCTAssertEqual(model.name, "Heron 35B")
    }

    func testMissingSpaceIsSeenBeforeTheDownload() throws {
        let best: LocalSuggestion = try Fixtures.decode(Fixtures.best)
        XCTAssertTrue(LocalModelOffer.lacksSpace(best, in: try Fixtures.library(freeBytes: 21_000_000_000)))
        XCTAssertFalse(LocalModelOffer.lacksSpace(best, in: try Fixtures.library()))
        XCTAssertFalse(LocalModelOffer.lacksSpace(best, in: nil))
    }

    func testReasonsLeaveOutWhatIsNotKnown() throws {
        XCTAssertEqual(LocalModelReason.rows(try Fixtures.decode(Fixtures.best)).count, 4)
        XCTAssertEqual(LocalModelReason.rows(try Fixtures.decode(Fixtures.smaller)).count, 2)
    }

    // MARK: - Words

    func testSizesAreRoundedTheWayPeopleSayThemAndNeverBreak() {
        let unbroken = { (text: String) in text.replacingOccurrences(of: " ", with: "\u{00A0}") }
        let file = { (bytes: Int64) in unbroken(bytes.formatted(.byteCount(style: .file, allowedUnits: [.gb]))) }
        XCTAssertEqual(LocalModelText.disk(52_340_000_000), file(52_000_000_000))
        XCTAssertEqual(LocalModelText.disk(6_240_000_000), file(6_200_000_000))
        XCTAssertEqual(LocalModelText.memory(65_536), unbroken(Int64(68_719_476_736).formatted(.byteCount(style: .memory, allowedUnits: [.gb]))))
    }

    func testPagesAreARoundNumber() {
        XCTAssertEqual(LocalModelText.pages(tokens: 131_072), 200)
        XCTAssertEqual(LocalModelText.pages(tokens: 32_768), 50)
        XCTAssertEqual(LocalModelText.pages(tokens: 1_000), 5)
    }

    func testLicenseTagsReadAsNames() {
        XCTAssertEqual(LocalModelText.license("apache-2.0"), "Apache 2.0")
        XCTAssertEqual(LocalModelText.license("mit"), "MIT")
        XCTAssertNil(LocalModelText.license("other"))
        XCTAssertNil(LocalModelText.license(nil))
    }

    func testTheRestOfADownloadIsSaidOnlyWhileItRuns() throws {
        let running: LocalDownload = try Fixtures.decode(Fixtures.download(extra: #","secondsLeft":1130"#))
        let paused: LocalDownload = try Fixtures.decode(Fixtures.download("paused", extra: #","secondsLeft":1130"#))
        XCTAssertTrue(LocalModelText.progress(running).contains("19"))
        XCTAssertFalse(LocalModelText.progress(paused).contains("19"))
    }

    // MARK: - Library

    func testTheLibraryIsReadAgainWhenADownloadLeavesTheList() async throws {
        let api = LocalModelsFake()
        api.library = try Fixtures.library()
        let model = LocalModelsViewModel()
        let download: LocalDownload = try Fixtures.decode(Fixtures.download())
        model.follow([download], api)
        XCTAssertEqual(api.calls, [])
        model.follow([], api)
        XCTAssertEqual(model.arriving, download)
        await model.waitUntilIdle()
        XCTAssertEqual(api.calls, ["library"])
        XCTAssertNil(model.arriving)
        XCTAssertNotNil(model.library)
    }

    func testModelsThatCannotBeReadSayWhyUntilTheyCan() async throws {
        let api = LocalModelsFake()
        api.refusal = .busy
        let model = LocalModelsViewModel()
        model.load(api)
        await model.waitUntilIdle()
        XCTAssertEqual(model.loadError, LocalModelText.refusal(LocalModelsRefusal.busy))
        api.refusal = nil
        api.library = try Fixtures.library()
        model.load(api)
        await model.waitUntilIdle()
        XCTAssertNil(model.loadError)
        XCTAssertNotNil(model.library)
    }

    func testARefusedDownloadSaysWhy() async {
        let api = LocalModelsFake()
        api.refusal = .gated
        let model = LocalModelsViewModel()
        let started = await model.download(repo: "acme/Heron", version: "Q6_K", api)
        XCTAssertFalse(started)
        XCTAssertEqual(model.errorMessage, LocalModelText.gated)
        XCTAssertNil(model.busyId)
    }

    func testAStandingDownloadResumesAndARunningOnePauses() async throws {
        let api = LocalModelsFake()
        let model = LocalModelsViewModel()
        for phase in ["running", "paused", "failed"] { await model.pauseOrResume(try Fixtures.decode(Fixtures.download(phase)), api) }
        XCTAssertEqual(api.calls.map { $0.prefix { $0 != " " } }, ["pauseLocalDownload", "resumeLocalDownload", "resumeLocalDownload"])
    }

    // MARK: - Folders

    func testNewModelsGoToTheMarkedFolder() throws {
        let library = try Fixtures.library(folders: [
            Fixtures.folder(downloads: false), Fixtures.folder("/Volumes/Archive/gguf", standard: false, freeBytes: 21_000_000_000, models: 4)
        ])
        let target = try XCTUnwrap(library.folder)
        XCTAssertEqual(LocalModelText.name(target), "gguf")
        XCTAssertTrue(LocalModelText.facts(target).contains("4"))
        XCTAssertTrue(LocalModelOffer.lacksSpace(try Fixtures.decode(Fixtures.best), in: library))
        let disconnected: LocalLibrary.Folder = try Fixtures.decode(Fixtures.folder("/Volumes/Archive/gguf", standard: false, connected: false))
        XCTAssertFalse(LocalModelText.place(disconnected).hasSuffix("."))
        XCTAssertEqual([4.0, 5.5].compactMap { LocalModelText.quality(bits: $0) }, ["Compact", "Balanced"])
    }

    func testAChangedFolderIsReadAtOnceAndARefusedOneSaysWhy() async throws {
        let api = LocalModelsFake()
        api.library = try Fixtures.library()
        let model = LocalModelsViewModel()
        await model.useFolder("/Volumes/Archive/gguf", as: .search, api)
        await model.waitUntilIdle()
        XCTAssertEqual(api.calls, ["folder /Volumes/Archive/gguf search", "library"])
        api.refusal = .tooWide
        await model.useFolder("/", as: .search, api)
        XCTAssertEqual(model.errorMessage, LocalModelText.refusal(LocalModelsRefusal.tooWide))
    }

    func testDeletingWhatTheEngineSavedReadsTheSizeAgain() async throws {
        let api = LocalModelsFake()
        api.library = try Fixtures.library(savedBytes: 1_900_000_000)
        let model = LocalModelsViewModel()
        await model.clearSaved(api)
        await model.waitUntilIdle()
        XCTAssertEqual(api.calls, ["clear saved", "library"])
        XCTAssertEqual(model.library?.savedBytes, 1_900_000_000)
    }

    func testComingBackToTheAppLooksAgainOnlyWhereModelsAreShown() async throws {
        let api = LocalModelsFake()
        api.library = try Fixtures.library()
        let model = LocalModelsViewModel()
        model.lookAgain(api)
        XCTAssertEqual(api.calls, [])
        model.load(api)
        await model.waitUntilIdle()
        model.lookAgain(api)
        await model.waitUntilIdle()
        XCTAssertEqual(api.calls, ["library", "library"])
    }

    // MARK: - Find models

    private func search(_ api: LocalModelsFake) async -> FindModelsViewModel {
        let model = FindModelsViewModel()
        model.search(api)
        await model.waitUntilIdle()
        return model
    }

    private func api() throws -> LocalModelsFake {
        let api = LocalModelsFake()
        api.results = [try Fixtures.result("acme/Whale", name: "Whale 400B", fit: "tooLarge"), try Fixtures.result("acme/Heron", name: "Heron 35B", fit: "fits")]
        let labels = [("Q4_K_M", 4, 30, true), ("Q5_K_S", 5, 36, false), ("Q6_K", 6, 45, true)]
        api.quick = try Fixtures.repository("acme/Heron", versions: labels.map { Fixtures.version($0.0, bits: $0.1, bytes: $0.2 * 1_000_000_000, main: $0.3) })
        api.measured = try Fixtures.repository("acme/Heron", versions: labels.map { Fixtures.version($0.0, bits: $0.1, bytes: $0.2 * 1_000_000_000, main: $0.3, fit: "fits") }, recommended: "Q6_K")
        return api
    }

    func testTheFirstFittingResultIsSelectedAndItsRecommendedVersionMarked() async throws {
        let model = await search(try api())
        XCTAssertEqual(model.shown.map(\.repo), ["acme/Heron"])
        XCTAssertEqual(model.selectedRepo, "acme/Heron")
        XCTAssertEqual(model.selectedVersion, "Q6_K")
        XCTAssertEqual(model.shownVersions.map(\.version), ["Q4_K_M", "Q6_K"])
        model.showsAllVersions = true
        XCTAssertEqual(model.shownVersions.count, 3)
    }

    func testAFailedSearchDoesNotKeepTheResultsOfTheWordsBefore() async throws {
        let api = LocalModelsFake()
        api.results = [try Fixtures.result("acme/Heron-GGUF", name: "Heron 35B", fit: "fits")]
        api.quick = try Fixtures.repository("acme/Heron-GGUF", versions: [Fixtures.version("Q6_K", bits: 6, bytes: 1_000)])
        api.measured = api.quick
        let model = FindModelsViewModel()
        model.search(api)
        await model.waitUntilIdle()
        XCTAssertEqual(model.shown.count, 1)
        api.refusal = .unreachable
        model.query = "wren"
        model.search(api)
        await model.waitUntilIdle()
        XCTAssertTrue(model.results.isEmpty)
        XCTAssertNil(model.selectedRepo)
        XCTAssertEqual(model.searchError, LocalModelText.refusal(LocalModelsRefusal.unreachable))
    }

    func testAChosenVersionStaysWhenTheMeasurementArrives() async throws {
        let api = try api()
        let model = await search(api)
        model.choose("Q4_K_M")
        model.show(onlyFitting: false, api)
        await model.waitUntilIdle()
        XCTAssertEqual(model.shown.count, 2)
        XCTAssertEqual(model.selectedVersion, "Q4_K_M")
    }

    func testAModelThatNeedsAnAgreementIsNotMeasured() async throws {
        let api = try api()
        api.quick = try Fixtures.repository("acme/Heron", versions: [], gated: true)
        let model = await search(api)
        XCTAssertEqual(api.calls, ["search ", "versions acme/Heron"])
        XCTAssertNil(model.selectedVersion)
    }

    func testAnAgreementGivenOutsideOpensTheModelOnTheNextLook() async throws {
        let api = try api()
        let open = api.quick
        api.quick = try Fixtures.repository("acme/Heron", versions: [], gated: true)
        let model = await search(api)
        api.quick = open
        model.lookAgain(api)
        XCTAssertNotNil(model.repository, "the card stays until the answer is there")
        await model.waitUntilIdle()
        XCTAssertEqual(model.selectedVersion, "Q6_K")
        let calls = api.calls.count
        model.lookAgain(api)
        XCTAssertEqual(api.calls.count, calls)
    }

    func testTheSignInAtTheHubIsReadLeniently() throws {
        let signedIn = try Fixtures.status(extra: #","account":{"state":"signed-in","name":"alice"}"#)
        XCTAssertEqual(signedIn.account?.state, .signedIn)
        XCTAssertNil(HubAccountText.failure(signedIn.account))
        let failed = try Fixtures.status(extra: #","account":{"state":"signed-out","failure":"new-reason"}"#)
        XCTAssertEqual(HubAccountText.failure(failed.account), "Hugging Face cannot be reached.")
        XCTAssertNil(try Fixtures.status().account)
    }

    func testTheHubAccountIsAskedByName() async throws {
        let api = LocalModelsFake()
        let model = LocalModelsViewModel()
        for action in [HubAccountAction.signIn, .cancel, .signOut] { await model.actOnHubAccount(action, api) }
        XCTAssertEqual(api.calls, ["signInToHub", "cancelHubSignIn", "signOutOfHub"])
    }

    func testAFailedMeasurementKeepsTheVersions() async throws {
        let api = try api()
        api.measured = nil
        let model = await search(api)
        XCTAssertNil(model.versionsError)
        XCTAssertEqual(model.shownVersions.count, 2)
        XCTAssertFalse(model.isMeasuring)
    }

    func testTheFilesOfAnotherPackerAreTakenWhenChosen() async throws {
        let api = try api()
        api.results = [try Fixtures.result("acme/Heron", name: "Heron 35B", fit: "fits", packers: ["acme", "birds"])]
        let model = await search(api)
        model.take(from: "birds/Heron 35B", api)
        await model.waitUntilIdle()
        XCTAssertEqual(model.packing?.packer, "birds")
        XCTAssertEqual(model.selected?.repo, "acme/Heron")
        XCTAssertEqual(api.calls.last, "measure birds/Heron 35B")
    }

    func testMakersAreAskedForOnceAndAgainOnlyWhenTheyDidNotAnswer() async {
        let api = LocalModelsFake()
        api.makers = [HubMaker(id: "heron-labs", name: "Heron Labs", logo: nil)]
        let makers = ModelMakers()
        await makers.learn(["heron-labs", "wren-labs", "", "heron-labs"], api)
        await makers.learn(["heron-labs", "wren-labs"], api)
        XCTAssertEqual(api.calls, ["makers heron-labs wren-labs", "makers wren-labs"])
        XCTAssertEqual([makers.name("heron-labs"), makers.name("wren-labs")], ["Heron Labs", "wren-labs"])
    }

    func testDaysAreReadInEveryFormTheyComeIn() {
        XCTAssertEqual(LocalModelText.day("2026-11"), LocalModelText.day("2026-11-01T08:00:00.000Z"))
        XCTAssertNotNil(LocalModelText.day("2026-11-02"))
        XCTAssertNil(LocalModelText.day("soon"))
        XCTAssertNil(LocalModelText.day(nil))
    }

    // MARK: - Providers

    func testMokunsOwnEngineIsAlwaysListedAndCountsOnlyWithAModel() {
        let rows = ProviderSourceRows.rows(connected: [], pending: [], settings: nil, catalog: [], status: [], hasOwnEngine: true)
        XCTAssertEqual(rows.map(\.id), ["mokun"])
        XCTAssertFalse(ProviderSourceRows.hasProvider(rows))
        let connected = ConnectedProviderRow(provider: "mokun", label: "Mokun", kind: .local, enabledModelCount: 1, credential: .notRequired, isLive: true)
        let withModel = ProviderSourceRows.rows(connected: [connected], pending: [], settings: nil, catalog: [], status: [], hasOwnEngine: true)
        XCTAssertEqual(withModel.count, 1)
        XCTAssertTrue(ProviderSourceRows.hasProvider(withModel))
    }

    func testTheEngineLineSaysWhyAStartFailedAndWhatIsUsed() throws {
        let library = try Fixtures.library()
        XCTAssertNil(LocalEngineStateLine.make(try Fixtures.status(), library: library))
        XCTAssertEqual(LocalEngineStateLine.make(try Fixtures.status(phase: "loading"), library: library)?.isWorking, true)
        let slow = LocalEngineStateLine.make(try Fixtures.status(phase: "loading", extra: #","loadingText":"Little memory is free.""#), library: library)
        XCTAssertEqual(slow, LocalEngineStateLine(text: "Little memory is free.", isWorking: true))
        let failed = LocalEngineStateLine.make(try Fixtures.status(phase: "failed", extra: #","failure":"damaged-file","failureText":"The file is damaged.""#), library: library)
        XCTAssertEqual(failed, LocalEngineStateLine(text: "The file is damaged.", failed: true))
        let spoke = LocalEngineStateLine.make(try Fixtures.status(phase: "failed", extra: #","failure":"unknown","hasLog":true"#), library: library)
        XCTAssertEqual(spoke?.hasLog, true)
        let loaded = LocalEngineStateLine.make(try Fixtures.status(phase: "ready", extra: #","usedMiB":38912"#), library: library)
        XCTAssertEqual(loaded?.text.contains("38"), true)
    }

    func testTheWordTableOfASlowDriveSaysSoWhileItIsReadFromThere() {
        let slow = LocalModelSetup.WordTable(sizeMiB: 20_900, onDisk: true, slowDrive: true)
        XCTAssertTrue(LocalModelSetupText.wordTable(slow, fromDrive: true).contains("slow drive"))
        XCTAssertFalse(LocalModelSetupText.wordTable(slow, fromDrive: false).contains("slow drive"))
        let fast = LocalModelSetup.WordTable(sizeMiB: 20_900, onDisk: true)
        XCTAssertFalse(LocalModelSetupText.wordTable(fast, fromDrive: true).contains("slow drive"))
    }

    func testTheWayToTheFoldersNamesWhatIsWrongFirst() throws {
        let folders = [Fixtures.folder(), Fixtures.folder("/Volumes/Travel/gguf", standard: false, downloads: false, connected: false)]
        let words = LocalModelText.whereKept(try Fixtures.library(folders: folders))
        XCTAssertTrue(words.contains("212"))
        XCTAssertTrue(words.contains("1 drive"))
        XCTAssertFalse(LocalModelText.whereKept(try Fixtures.library()).contains("drive"))
    }
}
