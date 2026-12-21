import XCTest
@testable import MokunGUIKit

/// Which hosts a page-requested open never reaches, run over `localHosts` of
/// `contracts/companion-link.json`; whole URLs are pinned by `contracts/mcp-app-open-link.json`.
final class LocalNetworkHostTests: XCTestCase {
    private struct Contract: Decodable {
        struct Host: Decodable {
            let host: String
            let local: Bool
        }
        let localHosts: [Host]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-link.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryHostOfTheContract() throws {
        let hosts = try loadContract().localHosts
        XCTAssertFalse(hosts.isEmpty)
        for entry in hosts {
            XCTAssertEqual(LocalNetworkHost.isLocal(entry.host), entry.local, "'\(entry.host)'")
        }
    }
}
