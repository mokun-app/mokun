import XCTest
@testable import MokunCompanion

/// The pause between reconnect attempts: doubling, capped, spread by jitter.
final class CompanionReconnectBackoffTests: XCTestCase {
    func testDelayDoublesUpToTheCeiling() {
        let delays = (1...7).map { ReconnectBackoff.delay(attempt: $0, unit: 0.5) }
        XCTAssertEqual(delays, [2, 4, 8, 16, 20, 20, 20])
    }

    func testJitterStaysWithinItsFractionOfTheBase() {
        XCTAssertEqual(ReconnectBackoff.delay(attempt: 2, unit: 0), 4 * 0.8, accuracy: 1e-9)
        XCTAssertEqual(ReconnectBackoff.delay(attempt: 2, unit: 1), 4 * 1.2, accuracy: 1e-9)
    }

    func testNonsenseAttemptCountsAreClamped() {
        XCTAssertEqual(ReconnectBackoff.delay(attempt: 0, unit: 0.5), 2)
        XCTAssertEqual(ReconnectBackoff.delay(attempt: 10_000, unit: 0.5), 20)
        XCTAssertEqual(ReconnectBackoff.delay(attempt: 3, unit: 7), 8 * 1.2, accuracy: 1e-9)
    }
}
