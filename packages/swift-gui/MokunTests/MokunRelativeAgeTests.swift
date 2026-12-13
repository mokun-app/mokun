import XCTest
@testable import Mokun

final class MokunRelativeAgeTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_800_000_000)

    func testSentenceStyleUsesTheLargestWholeUnit() {
        func text(_ secondsAgo: Double) -> String {
            MokunRelativeAge.text(since: now.addingTimeInterval(-secondsAgo), now: now)
        }
        XCTAssertEqual(text(30), "just now")
        XCTAssertEqual(text(5 * 60 + 20), "5m ago")
        XCTAssertEqual(text(3 * 3600 + 100), "3h ago")
        XCTAssertEqual(text(2 * 86400 + 5), "2d ago")
    }

    func testCompactStyleDropsTheSuffix() {
        func text(_ secondsAgo: Double) -> String {
            MokunRelativeAge.text(since: now.addingTimeInterval(-secondsAgo), now: now, style: .compact)
        }
        XCTAssertEqual(text(59), "now")
        XCTAssertEqual(text(60), "1m")
        XCTAssertEqual(text(86400), "1d")
    }

    func testMillisecondsOverloadMatchesTheDateOverload() {
        let ms = (now.timeIntervalSince1970 - 7200) * 1000
        XCTAssertEqual(MokunRelativeAge.text(sinceMilliseconds: ms, now: now), "2h ago")
    }
}
