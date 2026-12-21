import XCTest
@testable import MokunGUIKit

final class WelcomeGreetingsTests: XCTestCase {
    private func utc(_ y: Int, _ m: Int, _ d: Int, _ hour: Int) throws -> (Date, Calendar) {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = try XCTUnwrap(TimeZone(identifier: "UTC"))
        let date = try XCTUnwrap(cal.date(from: DateComponents(year: y, month: m, day: d, hour: hour)))
        return (date, cal)
    }

    func testEveryHourFallsIntoOneTimeOfDayPool() {
        let expected: [Int: WelcomeGreetings.Pool] = [
            4: .deepNight, 5: .earlyMorning, 8: .earlyMorning, 9: .morning, 11: .morning, 12: .midday,
            14: .midday, 15: .afternoon, 17: .afternoon, 18: .evening, 20: .evening, 21: .lateNight,
            23: .lateNight, 0: .deepNight
        ]
        for (hour, pool) in expected {
            XCTAssertEqual(WelcomeGreetings.timeOfDay(hour: hour), pool, "hour \(hour)")
        }
    }

    func testMondayFridaySaturdaySundayAddTheirOwnPoolAndMidweekDoesNot() throws {
        // 2026-12-02 is a Wednesday, 12-07 a Monday, 12-11 a Friday, 12-12 a Saturday, 12-13 a Sunday.
        let cases: [(Int, Int, WelcomeGreetings.Pool?)] = [
            (2, 10, nil), (7, 10, .monday), (11, 10, .friday), (12, 10, .saturday), (13, 10, .sunday)
        ]
        for (day, hour, pool) in cases {
            let (date, cal) = try utc(2026, 12, day, hour)
            let candidates = WelcomeGreetings.candidates(
                weekday: cal.component(.weekday, from: date), hour: hour, surface: .code)
            XCTAssertEqual(Set(candidates.map(\.pool)), Set([WelcomeGreetings.Pool.morning] + (pool.map { [$0] } ?? [])), "day \(day)")
        }
    }

    func testChatSurfaceNeverDrawsACodersLine() {
        for pool in WelcomeGreetings.Pool.allCases {
            let hour = pool == .deepNight ? 2 : 10
            let weekday = [WelcomeGreetings.Pool.sunday: 1, .monday: 2, .friday: 6, .saturday: 7][pool] ?? 4
            let chat = WelcomeGreetings.candidates(weekday: weekday, hour: hour, surface: .chat)
            let code = WelcomeGreetings.candidates(weekday: weekday, hour: hour, surface: .code)
            for line in chat { XCTAssertFalse(line.pool.codeOnly.contains(line.number), "\(line.pool) \(line.number)") }
            XCTAssertGreaterThan(code.count, chat.count, "\(pool): the Code surface draws the coder's lines too")
        }
    }

    func testStartPageStaysNeutralLikeChat() {
        let start = WelcomeGreetings.candidates(weekday: 4, hour: 6, surface: nil)
        let chat = WelcomeGreetings.candidates(weekday: 4, hour: 6, surface: .chat)
        let code = WelcomeGreetings.candidates(weekday: 4, hour: 6, surface: .code)
        XCTAssertEqual(start, chat)
        XCTAssertGreaterThan(code.count, start.count)
    }

    func testPickDrawsFromTheHoursPool() throws {
        let (date, cal) = try utc(2026, 12, 2, 22)
        let line = WelcomeGreetings.pick(surface: .chat, now: date, calendar: cal)
        XCTAssertTrue(WelcomeGreetings.Pool.lateNight.lines.contains(line))
    }

    func testCodeOnlyPositionsAndPoolSizesMatchTheSharedContract() throws {
        let contract = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("contracts/welcome-greetings.json")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: contract)) as? [String: Any])
        let codeOnly = try XCTUnwrap(json["codeOnly"] as? [String: [Int]])
        XCTAssertEqual(Set(codeOnly.keys), Set(WelcomeGreetings.Pool.allCases.map(\.rawValue)))
        for pool in WelcomeGreetings.Pool.allCases {
            XCTAssertEqual(pool.codeOnly, Set(codeOnly[pool.rawValue] ?? []), pool.rawValue)
            XCTAssertTrue(pool.codeOnly.allSatisfy { $0 >= 1 && $0 <= pool.lines.count }, pool.rawValue)
            XCTAssertTrue(pool.lines.allSatisfy { !$0.isEmpty })
        }
    }

    func testComposerPlaceholdersFollowTheSurfaceAndTopic() {
        XCTAssertEqual(ComposerPlaceholders.pool(surface: .chat).count, 8)
        XCTAssertEqual(ComposerPlaceholders.pool(surface: .code).count, 10)
        XCTAssertEqual(ComposerPlaceholders.pool(surface: .chat, topic: .research).count, 12)
        XCTAssertEqual(ComposerPlaceholders.pool(surface: .code, topic: .bug).count, 14)
        XCTAssertTrue(ComposerPlaceholders.pool(surface: .chat).contains(ComposerPlaceholders.pick(surface: .chat)))
        XCTAssertFalse(ComposerPlaceholders.pool(surface: .chat).contains("Ask for the small sharp fix"))
    }

    func testEveryLineIsTranslatedIntoEveryShippedLanguage() throws {
        let catalog = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Sources/MokunGUIKit/Localizable.xcstrings")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: catalog)) as? [String: Any])
        let strings = try XCTUnwrap(json["strings"] as? [String: [String: Any]])
        let lines = WelcomeGreetings.Pool.allCases.flatMap(\.lines)
            + ComposerPlaceholders.pool(surface: .chat, topic: .research)
            + ComposerPlaceholders.pool(surface: .code, topic: .bug)
        for line in lines {
            let locales = (strings[line]?["localizations"] as? [String: Any]).map { Set($0.keys) } ?? []
            XCTAssertEqual(locales, ["de", "es", "fr", "ja", "zh-Hans"], line)
        }
    }

    func testNoHourPoolLineNamesAClockTimeThePoolDoesNotCover() {
        let clock = try! NSRegularExpression(pattern: #"\b\d{1,2}\s?(AM|PM|a\.m\.|p\.m\.)"#, options: [.caseInsensitive])
        for hour in 0..<24 {
            for line in WelcomeGreetings.timeOfDay(hour: hour).lines {
                let range = NSRange(line.startIndex..., in: line)
                XCTAssertNil(clock.firstMatch(in: line, range: range), "hour \(hour) draws a line that names a time: \(line)")
            }
        }
    }
}
