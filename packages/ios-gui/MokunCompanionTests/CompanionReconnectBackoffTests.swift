import XCTest
@testable import MokunCompanion

/// The pause between reconnect attempts: doubling, capped, spread by jitter. The cases are `backoff` of
/// `contracts/companion-link.json`.
final class CompanionReconnectBackoffTests: XCTestCase {
    private struct Contract: Decodable {
        struct Case: Decodable {
            let attempt: Int
            let unit: Double
            let expected: Double
        }
        struct Backoff: Decodable {
            let ceiling: Double
            let jitterFraction: Double
            let cases: [Case]
        }
        let backoff: Backoff
    }

    private func loadContract() throws -> Contract.Backoff {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-link.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url)).backoff
    }

    func testTheConstantsAreTheContractsOnes() throws {
        let backoff = try loadContract()
        XCTAssertEqual(ReconnectBackoff.ceiling, backoff.ceiling)
        XCTAssertEqual(ReconnectBackoff.jitterFraction, backoff.jitterFraction)
    }

    func testEveryDelayOfTheContract() throws {
        for item in try loadContract().cases {
            XCTAssertEqual(
                ReconnectBackoff.delay(attempt: item.attempt, unit: item.unit), item.expected, accuracy: 1e-9,
                "attempt \(item.attempt), unit \(item.unit)")
        }
    }
}
