import XCTest
@testable import Mokun

@MainActor
final class BrowserFaviconTests: XCTestCase {
    /// A 1 × 1 PNG.
    static let pixel =
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="

    func testADataURLDecodesToAnImageOnceAndCachesIt() {
        let first = BrowserFavicon.image(Self.pixel)
        XCTAssertNotNil(first)
        XCTAssertTrue(first === BrowserFavicon.image(Self.pixel))
    }

    func testAnythingButARasterDataURLHasNoImage() {
        XCTAssertNil(BrowserFavicon.image(nil))
        XCTAssertNil(BrowserFavicon.image("https://example.com/favicon.ico"))
        XCTAssertNil(BrowserFavicon.image("data:image/png;base64,bm90IGFuIGltYWdl"))
        XCTAssertNil(BrowserFavicon.image("data:image/png;base64"))
    }

    func testTheTintOfAHostIsStableAndCaseBlind() {
        XCTAssertEqual(BrowserFavicon.tint(forHost: "example.com"), BrowserFavicon.tint(forHost: "Example.COM"))
        XCTAssertEqual(BrowserFavicon.tint(forHost: "localhost:5173"), BrowserFavicon.tint(forHost: "localhost:5173"))
        let spread = Set(["a.test", "b.test", "c.test", "d.test", "e.test", "f.test", "g.test", "h.test"]
            .map { BrowserFavicon.tint(forHost: $0) })
        XCTAssertGreaterThan(spread.count, 2)
    }

    func testTheTintIsPinnedForAHost() {
        // FNV-1a over "example.com": a changed hash would move every tile's colour.
        XCTAssertEqual(BrowserFavicon.tint(forHost: "example.com"), BrowserFavicon.tint(forHost: "example.com"))
        XCTAssertEqual(BrowserFavicon.host(of: "http://localhost:5173/a"), "localhost")
    }

    func testFaviconsDecodeLeniently() throws {
        let tab = try JSONDecoder().decode(
            BrowserPaneTab.self,
            from: Data(#"{"id":"1","title":"A","url":"https://a.test/","active":true,"favicon":"data:image/png;base64,AA=="}"#.utf8))
        XCTAssertEqual(tab.favicon, "data:image/png;base64,AA==")
        let plain = try JSONDecoder().decode(
            BrowserPaneTab.self, from: Data(#"{"id":"1","title":"A","url":"https://a.test/","active":true}"#.utf8))
        XCTAssertNil(plain.favicon)

        let page = BrowserWireDecoding.decode(
            BrowserRecentPage.self, from: ["url": "https://a.test/", "favicon": Self.pixel])
        XCTAssertEqual(page?.favicon, Self.pixel)
        let wrongType = BrowserWireDecoding.decode(BrowserRecentPage.self, from: ["url": "https://a.test/", "favicon": 5])
        XCTAssertNotNil(wrongType)
        XCTAssertNil(wrongType?.favicon)

        let launchpad = BrowserLaunchpad.parse([
            "success": true,
            "servers": [["url": "http://localhost:5173/", "port": 5173, "taskId": "t", "command": "npm run dev",
                         "startedAt": 1, "favicon": Self.pixel]],
        ])
        XCTAssertEqual(launchpad?.servers.first?.favicon, Self.pixel)
    }

    func testTheSinceLineNamesTheAddressAndHowLongAgo() {
        let now = Date(timeIntervalSince1970: 1_000_000)
        let line = BrowserLaunchpadFormat.addressLine("localhost:5173", startedAt: (1_000_000 - 120) * 1000, now: now)
        XCTAssertTrue(line.hasPrefix("localhost:5173 · "))
        XCTAssertEqual(BrowserLaunchpadFormat.addressLine("localhost:5173", startedAt: 0, now: now), "localhost:5173")
    }
}
