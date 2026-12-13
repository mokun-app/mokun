import XCTest
@testable import Mokun

final class MessageTimestampFormatterTests: XCTestCase {
    private var utc: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }

    func testTodayShowsOnlyTheTimeInTheLocalesOwnClock() {
        let now = Date(timeIntervalSince1970: 1_700_000_000 + 3600)
        let de = formatMessageTimestamp(
            1_700_000_000, locale: Locale(identifier: "de_DE"), calendar: utc, now: now)
        let us = formatMessageTimestamp(
            1_700_000_000, locale: Locale(identifier: "en_US"), calendar: utc, now: now)
        XCTAssertEqual(de, "22:13")
        XCTAssertTrue(us.contains("10:13") && us.contains("PM"), us)
    }

    func testOlderMessagesCarryTheDateInTheLocalesOwnOrder() {
        let now = Date(timeIntervalSince1970: 1_700_000_000 + 5 * 86_400)
        let de = formatMessageTimestamp(
            1_700_000_000, locale: Locale(identifier: "de_DE"), calendar: utc, now: now)
        let us = formatMessageTimestamp(
            1_700_000_000, locale: Locale(identifier: "en_US"), calendar: utc, now: now)
        XCTAssertTrue(de.hasPrefix("14.11.2023"), de)
        XCTAssertTrue(us.hasPrefix("11/14/2023"), us)
    }

    func testDurationStringFormatsSecondsAndMinutes() {
        XCTAssertEqual(durationString(from: 1_700_000_000, to: 1_700_000_015), "15s")
        XCTAssertEqual(durationString(from: 1_700_000_000, to: 1_700_000_125), "2m 5s")
    }

    func testDurationStringNormalizesMilliseconds() {
        XCTAssertEqual(durationString(from: 1_700_000_000_000, to: 1_700_000_003_000), "3s")
    }

    func testDurationStringSuppressesTinyDurations() {
        XCTAssertNil(durationString(from: 1_700_000_000, to: 1_700_000_001))
    }

    func testElapsedLabelFollowsTheLocalesUnitsAndClampsNegatives() {
        let english = Locale(identifier: "en_US")
        XCTAssertEqual(elapsedLabel(seconds: 42, locale: english), "42s")
        XCTAssertEqual(elapsedLabel(seconds: 185, locale: english), "3m 5s")
        XCTAssertEqual(elapsedLabel(seconds: 3_720, locale: english), "1h 2m")
        XCTAssertEqual(elapsedLabel(seconds: -5, locale: english), "0s")
        XCTAssertNotEqual(elapsedLabel(seconds: 185, locale: Locale(identifier: "ja_JP")), "3m 5s")
    }
}
