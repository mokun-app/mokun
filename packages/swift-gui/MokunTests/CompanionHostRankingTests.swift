import XCTest
@testable import Mokun

/// The ordering rules are shared with the Tauri client through
/// `contracts/companion-host-ranking.json`.
final class CompanionHostRankingTests: XCTestCase {
    private struct Case: Decodable {
        struct Entry: Decodable {
            let label: String
            let address: String
        }
        let name: String
        let addresses: [String]
        let primary: String?
        let expected: [Entry]
    }

    private func contractCases() throws -> [Case] {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
        root.appendPathComponent("contracts/companion-host-ranking.json")
        struct Contract: Decodable { let cases: [Case] }
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root)).cases
    }

    func testRankingMatchesTheSharedContract() throws {
        for item in try contractCases() {
            let ranked = CompanionHostRanking.rank(item.addresses, primary: item.primary)
            XCTAssertEqual(ranked.map(\.address), item.expected.map(\.address), item.name)
            XCTAssertEqual(
                ranked.map { CompanionHostRanking.isPrivateLANAddress($0.address) },
                item.expected.map { $0.label == "lan" },
                item.name
            )
        }
    }
}
