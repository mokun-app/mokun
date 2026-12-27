import XCTest
@testable import Mokun

/// "Compare with the running app": what the Canvas does with the runtime's answer and with the
/// addresses the user typed. Tauri's `domain/compare-app.test.ts` asserts the same rules.
@MainActor
final class CanvasCompareModelTests: XCTestCase {
    private let pricing = "http://localhost:5173/pricing"

    private func answer(
        differences: [[String: Any]] = [
            ["kind": "color", "subject": "button", "property": "backgroundColor", "mockup": "#0e7490", "app": "#7c3aed"]
        ],
        omitted: Int = 2
    ) -> [String: Any] {
        [
            "success": true, "identical": false, "differences": differences, "omitted": omitted,
            "appUrl": pricing,
            "mockupPngBase64": Data([1, 2, 3]).base64EncodedString(),
            "appPngBase64": Data([4, 5, 6]).base64EncodedString(),
        ]
    }

    // MARK: Decoding

    func testAComparisonCarriesBothPicturesAndTheDifferences() {
        guard case .compared(let compared) = CanvasCompareOutcome.decode(answer()) else {
            return XCTFail("not a comparison")
        }
        XCTAssertEqual(compared.appUrl, pricing)
        XCTAssertEqual(compared.mockupPng, Data([1, 2, 3]))
        XCTAssertEqual(compared.appPng, Data([4, 5, 6]))
        XCTAssertEqual(
            compared.differences,
            [CompareDifference(subject: .button, property: .backgroundColor, mockup: "#0e7490", app: "#7c3aed")])
        XCTAssertEqual(compared.omitted, 2)
    }

    func testADifferenceTheClientHasNoWordsForIsStillListed() {
        let unknown: [String: Any] = ["kind": "color", "subject": "sidebar", "property": "textColor", "mockup": "a", "app": "b"]
        guard case .compared(let compared) = CanvasCompareOutcome.decode(answer(differences: [unknown], omitted: 1)) else {
            return XCTFail("not a comparison")
        }
        XCTAssertEqual(compared.differences, [CompareDifference(subject: nil, property: .textColor, mockup: "a", app: "b")])
        XCTAssertTrue(compared.differences[0].line.contains("a") && compared.differences[0].line.contains("b"))
        XCTAssertFalse(compared.differences[0].line.contains(CompareDifference.Property.textColor.label))
        XCTAssertEqual(compared.omitted, 1)
    }

    func testAHostThatIsNotThisComputerAsksForConfirmation() {
        let raw: [String: Any] = [
            "success": false, "code": "compare_host_unconfirmed", "host": "staging.example.com", "error": "Confirm…",
        ]
        XCTAssertEqual(CanvasCompareOutcome.decode(raw), .needsConfirmation(host: "staging.example.com"))
    }

    func testAFailureCarriesTheRuntimesWords() {
        let raw: [String: Any] = ["success": false, "code": "url_invalid", "error": "Use the web address of a site."]
        XCTAssertEqual(CanvasCompareOutcome.decode(raw), .failed("Use the web address of a site."))
        XCTAssertEqual(CanvasCompareOutcome.decode(nil), .failed(String(localized: "Request failed.")))
    }

    func testAnAnswerWithoutAPictureOrWithAMalformedListFails() {
        var noPicture = answer()
        noPicture["appPngBase64"] = nil
        var badBase64 = answer()
        badBase64["mockupPngBase64"] = "!!!"
        var badList = answer()
        badList["differences"] = "none"
        for raw in [noPicture, badBase64, badList] {
            guard case .failed = CanvasCompareOutcome.decode(raw) else { return XCTFail("decoded \(raw)") }
        }
    }

    // MARK: Wording and addresses

    func testADifferenceIsWordedWithTheElementTheValuesAndNoCSS() {
        let line = CompareDifference(subject: .button, property: .backgroundColor, mockup: "#0e7490", app: "#7c3aed").line
        XCTAssertTrue(line.contains(CompareDifference.Subject.button.label))
        XCTAssertTrue(line.contains(CompareDifference.Property.backgroundColor.label))
        XCTAssertTrue(line.contains("#0e7490") && line.contains("#7c3aed"))
        XCTAssertFalse(line.contains("background-color"))
    }

    func testTheNewestAddressComesFirstWithinTheCap() {
        XCTAssertEqual(CanvasCompareModel.remembered(["http://a/", "http://b/"], adding: "http://b/"), ["http://b/", "http://a/"])
        let many = (0..<CanvasCompareModel.maxRemembered).map { "http://host\($0)/" }
        let next = CanvasCompareModel.remembered(many, adding: "http://new/")
        XCTAssertEqual(next.count, CanvasCompareModel.maxRemembered)
        XCTAssertEqual(next.first, "http://new/")
        XCTAssertEqual(CanvasCompareModel.remembered(["http://a/"], adding: "   "), ["http://a/"])
    }

    func testTheDefaultWindowIsNoDevice() {
        XCTAssertNil(CanvasCompareModel.wireDevice("fit"))
        XCTAssertEqual(CanvasCompareModel.wireDevice("phone"), "phone")
    }

    // MARK: The state machine

    @MainActor
    private final class FakeClient: CanvasCompareClient {
        var outcomes: [CanvasCompareOutcome]
        private(set) var requests: [(address: String, device: String, confirmedHost: String?)] = []
        init(_ outcomes: [CanvasCompareOutcome]) { self.outcomes = outcomes }

        func compareMockupWithApp(
            ref: String, address: String, device: String, confirmedHost: String?, sessionId: String
        ) async -> CanvasCompareOutcome {
            requests.append((address, device, confirmedHost))
            return outcomes.removeFirst()
        }
    }

    private var compared: CanvasCompareOutcome.Compared {
        CanvasCompareOutcome.Compared(
            appUrl: pricing, mockupPng: Data([1]), appPng: Data([2]), differences: [], omitted: 0)
    }

    private func isolatedDefaults() -> UserDefaults {
        let name = "CanvasCompareModelTests.\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: name)!
        addTeardownBlock { defaults.removePersistentDomain(forName: name) }
        return defaults
    }

    @MainActor
    private final class FakeRecents: BrowserRecentPagesClient {
        var pages: [BrowserRecentPage]
        var persisted = true
        private(set) var asks: [[String]] = []
        init(_ pages: [String] = []) { self.pages = pages.map { BrowserRecentPage(url: $0) } }

        func browserPaneRecentPages(limit: Int?, add: [BrowserRecentPage], sessionId: String?) async -> BrowserRecentPagesResult? {
            asks.append(add.map(\.url))
            if persisted { pages = add.reversed() + pages.filter { page in !add.contains { $0.url == page.url } } }
            return BrowserRecentPagesResult(persisted: persisted, pages: pages)
        }
    }

    func testTheSuggestionsComeFromTheRuntimesRecentPages() async {
        let recents = FakeRecents([pricing, "http://localhost:5173/"])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: "/work/shop", sessionId: "s", recents: recents)
        await model.loading?.value
        XCTAssertEqual(model.remembered, [pricing, "http://localhost:5173/"])
    }

    func testAComparedAddressIsAppendedToTheRuntimesList() async {
        let recents = FakeRecents()
        let client = FakeClient([.compared(compared)])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: nil, sessionId: "s", recents: recents)
        await model.loading?.value
        model.address = "  \(pricing)  "
        await model.compare(ref: "r", device: "desktop", sessionId: "s", client: client)
        await Task.yield()

        XCTAssertEqual(model.status, .done(compared))
        XCTAssertEqual(client.requests.first?.address, pricing)
        XCTAssertEqual(client.requests.first?.device, "desktop")
        XCTAssertEqual(model.remembered, [pricing])
        XCTAssertEqual(recents.asks.last, [pricing])
    }

    func testTheOldWorkspaceListGoesOverOnceAndIsRemoved() async {
        let defaults = isolatedDefaults()
        let key = MokunDefaultsKey.compareAddresses(workspace: "/work/shop")
        defaults.set([pricing, "http://localhost:5173/"], forKey: key)
        let recents = FakeRecents()
        let model = CanvasCompareModel(defaults: defaults)
        model.open(page: "p.html", workspaceRoot: "/work/shop", sessionId: "s", recents: recents)
        await model.loading?.value

        XCTAssertEqual(recents.asks.first, ["http://localhost:5173/", pricing], "oldest first, so the newest stays the latest")
        XCTAssertEqual(model.remembered, [pricing, "http://localhost:5173/"])
        XCTAssertNil(defaults.object(forKey: key))
    }

    func testTheOldListStaysWhereNothingIsPersistedOrNothingAnswered() async {
        let defaults = isolatedDefaults()
        let key = MokunDefaultsKey.compareAddresses(workspace: "/work/shop")
        defaults.set([pricing], forKey: key)
        let incognito = FakeRecents()
        incognito.persisted = false
        let model = CanvasCompareModel(defaults: defaults)
        model.open(page: "p.html", workspaceRoot: "/work/shop", sessionId: "s", recents: incognito)
        await model.loading?.value
        XCTAssertEqual(defaults.stringArray(forKey: key), [pricing])

        model.open(page: "p.html", workspaceRoot: "/work/shop", sessionId: "s", recents: nil)
        await model.loading?.value
        XCTAssertEqual(model.remembered, [pricing])
        XCTAssertEqual(defaults.stringArray(forKey: key), [pricing])
    }

    func testTheSuggestionsRepeatNoAddressAndStayFew() {
        let pages = (0..<8).map { BrowserRecentPage(url: "http://localhost/\($0 % 6)") }
        XCTAssertEqual(CanvasCompareModel.addresses(of: pages).count, CanvasCompareModel.maxRemembered)
        XCTAssertEqual(Set(CanvasCompareModel.addresses(of: pages)).count, CanvasCompareModel.maxRemembered)
    }

    func testAHostThatIsNotThisComputerIsAskedAboutAndSentAgainConfirmed() async {
        let client = FakeClient([.needsConfirmation(host: "staging.example.com"), .compared(compared)])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: nil, sessionId: "s", recents: nil)
        model.address = "https://staging.example.com/pricing"
        await model.compare(ref: "r", device: "fit", sessionId: "s", client: client)
        XCTAssertEqual(model.status, .confirm(host: "staging.example.com"))
        XCTAssertNil(client.requests.last?.confirmedHost)

        await model.compare(
            ref: "r", device: "fit", confirmedHost: "staging.example.com", sessionId: "s", client: client)
        XCTAssertEqual(model.status, .done(compared))
        XCTAssertEqual(client.requests.last?.confirmedHost, "staging.example.com")
        XCTAssertEqual(model.remembered, ["https://staging.example.com/pricing"])
    }

    func testCancellingTheQuestionSendsNothingMore() async {
        let client = FakeClient([.needsConfirmation(host: "10.0.0.5")])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: nil, sessionId: "s", recents: nil)
        model.address = "http://10.0.0.5:3000/"
        await model.compare(ref: "r", device: "fit", sessionId: "s", client: client)
        model.cancelConfirmation()
        XCTAssertEqual(model.status, .idle)
        XCTAssertEqual(client.requests.count, 1)
    }

    func testAFailureShowsTheRuntimesReasonAndRemembersNothing() async {
        let client = FakeClient([.failed("This address is refused.")])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: "/work/shop", sessionId: "s", recents: nil)
        model.address = "http://169.254.169.254/"
        await model.compare(ref: "r", device: "fit", sessionId: "s", client: client)
        XCTAssertEqual(model.status, .failed("This address is refused."))
        XCTAssertEqual(model.remembered, [])
    }

    func testABlankAddressSendsNothingAndAnotherPageClosesThePanel() async {
        let client = FakeClient([])
        let model = CanvasCompareModel(defaults: isolatedDefaults())
        model.open(page: "p.html", workspaceRoot: nil, sessionId: "s", recents: nil)
        model.address = "   "
        await model.compare(ref: "r", device: "fit", sessionId: "s", client: client)
        XCTAssertTrue(client.requests.isEmpty)
        XCTAssertTrue(model.isShown(for: "p.html"))
        XCTAssertFalse(model.isShown(for: "q.html"))
        model.close()
        XCTAssertFalse(model.isShown(for: "p.html"))
    }
}
