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

/// A runtime that is shutting down refused the request: the phone treats it as a computer it cannot reach yet.
final class CompanionRuntimeEndingTests: XCTestCase {
    private let refusal = Data(
        #"{"id":"unknown","error":{"code":503,"message":"This runtime is shutting down","reason":"runtime_ending"}}"#.utf8)

    func testOnlyAnEndingRuntimesRefusalCounts() {
        XCTAssertTrue(CompanionAPI.isRuntimeEnding(refusal, status: 503))
        XCTAssertFalse(CompanionAPI.isRuntimeEnding(refusal, status: 200))
        XCTAssertFalse(CompanionAPI.isRuntimeEnding(Data(#"{"error":"runtime_not_running"}"#.utf8), status: 503))
        XCTAssertFalse(CompanionAPI.isRuntimeEnding(Data("busy".utf8), status: 503))
    }

    func testACodeSurfaceWaitsForTheSuccessorInsteadOfGivingUp() {
        XCTAssertEqual(SurfaceRefusal.decode(status: 503, body: refusal), .runtimeNotRunning)
    }
}
