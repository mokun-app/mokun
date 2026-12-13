import XCTest
@testable import Mokun

@MainActor
private final class CookieRecordingClient: BrowserCookieImportClient {
    var calls: [[String: Any]] = []
    var answers: [String: BrowserCookieAnswer] = [:]

    func browserPaneCookies(_ params: [String: Any], sessionId: String?) async -> BrowserCookieAnswer {
        calls.append(params)
        return answers[params["action"] as? String ?? ""] ?? BrowserCookieAnswer(success: true)
    }

    var actions: [String] { calls.compactMap { $0["action"] as? String } }
}

@MainActor
final class BrowserCookieImportTests: XCTestCase {
    private let chrome = BrowserCookieSource(
        id: "chrome:Default", browser: "chrome", browserName: "Google Chrome", profileName: "Mein Chrome",
        bundleId: "com.google.Chrome"
    )

    private func makeStore(authenticated: Bool = true) -> (BrowserCookieImportStore, CookieRecordingClient) {
        let client = CookieRecordingClient()
        client.answers["sources"] = BrowserCookieAnswer(
            success: true,
            sources: [chrome],
            status: BrowserCookieStatus(persist: false, persistAvailable: true, cookies: 0, sites: 0)
        )
        client.answers["scan"] = BrowserCookieAnswer(
            success: true,
            token: "t1",
            sites: [BrowserCookieSite(site: "github.com", cookies: 4), BrowserCookieSite(site: "bank.com", cookies: 2)],
            unreadable: 3
        )
        client.answers["import"] = BrowserCookieAnswer(success: true, imported: .init(cookies: 4, sites: 1))
        let store = BrowserCookieImportStore()
        store.client = client
        store.authenticate = { _ in authenticated }
        return (store, client)
    }

    private func settle() async {
        for _ in 0..<20 { await Task.yield() }
    }

    func testOfferOpensOnceAndOnlyWhileThePaneIsVisible() async {
        let (store, _) = makeStore()
        store.observeOffer("offer", paneVisible: false, sessionId: "s1")
        XCTAssertFalse(store.isPresented)
        store.observeOffer("available", paneVisible: true, sessionId: "s1")
        XCTAssertFalse(store.isPresented)
        store.observeOffer("offer", paneVisible: true, sessionId: "s1")
        XCTAssertTrue(store.isPresented)
        store.close()
        // The runtime scalar may still say "offer" until the dismiss lands.
        store.observeOffer("offer", paneVisible: true, sessionId: "s1")
        XCTAssertFalse(store.isPresented)
    }

    func testNotNowAnswersTheOffer() async {
        let (store, client) = makeStore()
        store.present(sessionId: "s1")
        await settle()
        XCTAssertEqual(store.selectedSource?.id, "chrome:Default")
        XCTAssertTrue(store.persist, "stay signed in defaults on while the jar is empty")
        store.close()
        await settle()
        XCTAssertEqual(client.actions, ["sources", "dismiss"])
    }

    func testImportWalksTouchIdScanAndChosenSites() async {
        let (store, client) = makeStore()
        store.present(sessionId: "s1")
        await settle()
        store.continueToSites()
        await settle()
        XCTAssertEqual(store.step, .sites)
        XCTAssertEqual(store.sites.map(\.site), ["github.com", "bank.com"])
        XCTAssertEqual(store.unreadable, 3)
        XCTAssertTrue(store.selectedSites.isEmpty, "no website is chosen for the user")

        store.filter = "git"
        store.setAllVisible(true)
        XCTAssertEqual(store.selectedSites, ["github.com"])

        var imported = false
        store.importSelected { imported = true }
        await settle()
        XCTAssertTrue(imported)
        XCTAssertFalse(store.isPresented)
        let importCall = client.calls.first { $0["action"] as? String == "import" }
        XCTAssertEqual(importCall?["token"] as? String, "t1")
        XCTAssertEqual(importCall?["sites"] as? [String], ["github.com"])
        XCTAssertEqual(importCall?["persist"] as? Bool, true)
        XCTAssertFalse(client.actions.contains("dismiss"))
    }

    func testDeclinedTouchIdNeverReadsTheBrowser() async {
        let (store, client) = makeStore(authenticated: false)
        store.present(sessionId: "s1")
        await settle()
        store.continueToSites()
        await settle()
        XCTAssertEqual(store.step, .choose)
        XCTAssertFalse(client.actions.contains("scan"))
    }

    func testRuntimeRefusalStaysOnTheBrowserStep() async {
        let (store, client) = makeStore()
        client.answers["scan"] = BrowserCookieAnswer(
            success: false, error: "macOS did not unlock \"Chrome Safe Storage\".", code: "keychain_denied"
        )
        store.present(sessionId: "s1")
        await settle()
        store.continueToSites()
        await settle()
        XCTAssertEqual(store.step, .choose)
        XCTAssertEqual(store.failure, "macOS did not unlock \"Chrome Safe Storage\".")
    }

    func testAnswerDecodesWithoutCookieValues() {
        let answer = BrowserCookieAnswer.parse([
            "success": true,
            "token": "t",
            "sites": [["site": "github.com", "cookies": 2]],
            "unreadable": 0
        ])
        XCTAssertTrue(answer.success)
        XCTAssertEqual(answer.sites, [BrowserCookieSite(site: "github.com", cookies: 2)])
        XCTAssertFalse(BrowserCookieAnswer.parse(nil).success)
    }
}
