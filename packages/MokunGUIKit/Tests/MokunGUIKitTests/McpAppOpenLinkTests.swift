import XCTest
@testable import MokunGUIKit

final class McpAppOpenLinkTests: XCTestCase {
    /// `contracts/mcp-app-open-link.json`, also read by the Tauri host.
    func testDecisionAgreesWithTheSharedFixture() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/mcp-app-open-link.json"))
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        let cases = try XCTUnwrap(json["cases"] as? [[String: Any]])
        XCTAssertGreaterThan(cases.count, 20)
        for entry in cases {
            let raw = try XCTUnwrap(entry["url"] as? String)
            let activated = try XCTUnwrap(entry["activated"] as? Bool)
            let expect = try XCTUnwrap(entry["expect"] as? String)
            let label: String
            switch McpAppOpenLink.decide(raw, activated: activated) {
            case .refuse: label = "refuse"
            case .open: label = "open"
            case .confirm: label = "confirm"
            }
            XCTAssertEqual(label, expect, "\(raw) activated=\(activated)")
        }
    }

    func testHostClassification() {
        XCTAssertTrue(LocalNetworkHost.isLocal("[::1]"))
        XCTAssertTrue(LocalNetworkHost.isLocal(""))
        XCTAssertFalse(LocalNetworkHost.isLocal("example.com"))
        XCTAssertFalse(LocalNetworkHost.isLocal("localhost.example.com"))
    }

    func testLanOnlyNamesAreLocalAndRefused() {
        for raw in ["http://router/", "http://nas.lan/", "http://printer.home.arpa/", "http://files.corp/x"] {
            XCTAssertEqual(McpAppOpenLink.decide(raw, activated: true), .refuse, raw)
        }
        XCTAssertFalse(LocalNetworkHost.isLocal("lan.example.org"))
    }
}
