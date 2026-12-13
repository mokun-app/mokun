import UIKit
import XCTest
@testable import MokunCompanion

/// The launchpad answer, the favicon contract and the stable tint of a site's letter tile.
final class CompanionBrowserLaunchpadTests: XCTestCase {
    private func pngDataURL(prefix: String = "data:image/png;base64,") -> String {
        let image = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4)).image { context in
            UIColor.red.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        return prefix + image.pngData()!.base64EncodedString()
    }

    func testAcceptsRasterDataURLsOnly() {
        for prefix in ["data:image/png;base64,", "data:image/jpeg;base64,", "DATA:image/gif;base64,"] {
            XCTAssertNotNil(BrowserPaneFavicon.imageData(pngDataURL(prefix: prefix)), prefix)
        }
        XCTAssertNil(BrowserPaneFavicon.imageData(pngDataURL(prefix: "data:image/svg+xml;base64,")))
        XCTAssertNil(BrowserPaneFavicon.imageData(pngDataURL(prefix: "data:text/html;base64,")))
        XCTAssertNil(BrowserPaneFavicon.imageData("https://example.test/favicon.ico"))
        XCTAssertNil(BrowserPaneFavicon.imageData("data:image/png;base64,%%%"))
        XCTAssertNil(BrowserPaneFavicon.imageData(nil))
    }

    func testRejectsOversizedIcons() {
        let big = Data(count: BrowserPaneFavicon.maxBytes + 1).base64EncodedString()
        XCTAssertNil(BrowserPaneFavicon.imageData("data:image/png;base64," + big))
    }

    func testDecodesAndCachesAnImage() throws {
        let url = pngDataURL()
        let first = try XCTUnwrap(BrowserPaneFavicon.image(url))
        XCTAssertTrue(first === BrowserPaneFavicon.image(url))
        XCTAssertNil(BrowserPaneFavicon.image("data:image/png;base64,AAAA"))
    }

    func testTintIsStableAndInRange() {
        let first = BrowserPaneFavicon.tintIndex(host: "example.test", count: 6)
        XCTAssertEqual(first, BrowserPaneFavicon.tintIndex(host: "EXAMPLE.test", count: 6))
        XCTAssertEqual(first, 3)
        let hosts = (0..<40).map { "site\($0).test" }
        let used = Set(hosts.map { BrowserPaneFavicon.tintIndex(host: $0, count: 6) })
        XCTAssertTrue(used.allSatisfy { (0..<6).contains($0) })
        XCTAssertGreaterThan(used.count, 3)
        XCTAssertEqual(BrowserPaneFavicon.tintIndex(host: "x", count: 0), 0)
    }

    func testHostAndLetter() {
        XCTAssertEqual(BrowserPaneFavicon.host(of: "https://www.example.test/a?b=1"), "example.test")
        XCTAssertEqual(BrowserPaneFavicon.host(of: "http://localhost:5173/"), "localhost")
        XCTAssertEqual(BrowserPaneFavicon.letter(host: "example.test"), "E")
        XCTAssertEqual(BrowserPaneFavicon.letter(host: "127.0.0.1"), "1")
        XCTAssertEqual(BrowserPaneFavicon.letter(host: "..."), "#")
    }

    func testLaunchpadDecodesLeniently() throws {
        let json = """
        {"result":{"servers":[{"url":"http://localhost:5173/","port":5173,"startedAt":1700000000000,
        "scriptName":"web","favicon":"data:image/png;base64,AAAA"},{"url":"http://localhost:3011/","port":3011,"favicon":7}],
        "recent":[{"url":"https://example.test/","title":"Example","at":1},{"url":"https://other.test/"}]}}
        """
        let pad = try XCTUnwrap(BrowserPaneLaunchpad.parse(Data(json.utf8)))
        XCTAssertEqual(pad.servers.count, 2)
        XCTAssertEqual(pad.servers[0].startedAt, Date(timeIntervalSince1970: 1_700_000_000))
        XCTAssertEqual(pad.servers[0].scriptName, "web")
        XCTAssertNil(pad.servers[1].favicon)
        XCTAssertNil(pad.servers[1].startedAt)
        XCTAssertEqual(pad.recent.map(\.title), ["Example", ""])
        XCTAssertFalse(pad.isEmpty)
    }

    func testServerDetailJoinsNameAndAge() {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let server = BrowserPaneLaunchpad.Server(
            url: "http://localhost:1/", port: 1, startedAt: now.addingTimeInterval(-120), scriptName: "web")
        let detail = BrowserPaneLaunchpadView.serverDetail(server, now: now)
        XCTAssertTrue(detail?.hasPrefix("web · ") == true, detail ?? "nil")
        XCTAssertNil(BrowserPaneLaunchpadView.serverDetail(.init(url: "x", port: 1), now: now))
    }

    func testBlankTabCountsAsNoPage() throws {
        func state(_ url: String, loading: Bool = false) throws -> BrowserPaneState {
            let json = #"{"url":"\#(url)","title":"","loading":\#(loading),"tabs":[]}"#
            return try JSONDecoder().decode(BrowserPaneState.self, from: Data(json.utf8))
        }
        XCTAssertTrue(try state("").isBlankPage)
        XCTAssertTrue(try state("about:blank").isBlankPage)
        XCTAssertFalse(try state("about:blank", loading: true).isBlankPage)
        XCTAssertFalse(try state("https://example.test/").isBlankPage)
    }
}
