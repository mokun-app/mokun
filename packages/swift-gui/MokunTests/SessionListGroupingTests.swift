import XCTest
@testable import Mokun

final class SessionListGroupingTests: XCTestCase {
    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Berlin")!
        return calendar
    }

    /// 2026-03-18 12:00 in Berlin.
    private var now: Date {
        calendar.date(from: DateComponents(year: 2026, month: 3, day: 18, hour: 12))!
    }

    private func session(_ id: String, daysAgo: Int, hour: Int = 9, pinned: Bool = false) -> SessionSummary {
        var parts = DateComponents(year: 2026, month: 3, day: 18, hour: hour)
        parts.day = 18 - daysAgo
        let date = calendar.date(from: parts)!
        return SessionSummary(
            id: id,
            title: id,
            updatedAt: date.timeIntervalSince1970 * 1000,
            messageCount: 1,
            projectName: nil,
            workspaceRoot: nil,
            pinnedAt: pinned ? 1 : nil
        )
    }

    private func ids(_ groups: [SessionListGrouping.Group], _ bucket: SessionListGrouping.Bucket) -> [String] {
        groups.first { $0.bucket == bucket }?.sessions.map(\.id) ?? []
    }

    func testGroupsFollowCalendarDaysNotTwentyFourHourSpans() {
        let sessions = [
            session("late-today", daysAgo: 0, hour: 0),
            session("yesterday-evening", daysAgo: 1, hour: 23),
            session("two-days", daysAgo: 2),
            session("seven-days", daysAgo: 7),
            session("eight-days", daysAgo: 8),
        ]
        let groups = SessionListGrouping.groups(sessions, now: now, calendar: calendar)
        XCTAssertEqual(groups.map(\.bucket), [.today, .yesterday, .previousWeek, .older])
        XCTAssertEqual(ids(groups, .today), ["late-today"])
        XCTAssertEqual(ids(groups, .yesterday), ["yesterday-evening"])
        XCTAssertEqual(ids(groups, .previousWeek), ["two-days", "seven-days"])
        XCTAssertEqual(ids(groups, .older), ["eight-days"])
    }

    func testPinnedChatsLeadRegardlessOfDate() {
        let sessions = [
            session("old-pinned", daysAgo: 40, pinned: true),
            session("fresh", daysAgo: 0),
            session("fresh-pinned", daysAgo: 0, pinned: true),
        ]
        let groups = SessionListGrouping.groups(sessions, now: now, calendar: calendar)
        XCTAssertEqual(groups.map(\.bucket), [.pinned, .today])
        XCTAssertEqual(ids(groups, .pinned), ["old-pinned", "fresh-pinned"])
        XCTAssertEqual(ids(groups, .today), ["fresh"])
    }

    func testOrderInsideAGroupIsTheInputOrder() {
        let sessions = [
            session("b", daysAgo: 0, hour: 8),
            session("a", daysAgo: 0, hour: 10),
            session("c", daysAgo: 0, hour: 9),
        ]
        let groups = SessionListGrouping.groups(sessions, now: now, calendar: calendar)
        XCTAssertEqual(ids(groups, .today), ["b", "a", "c"])
    }

    func testEmptyGroupsAreLeftOut() {
        XCTAssertTrue(SessionListGrouping.groups([], now: now, calendar: calendar).isEmpty)
        let groups = SessionListGrouping.groups([session("x", daysAgo: 30)], now: now, calendar: calendar)
        XCTAssertEqual(groups.map(\.bucket), [.older])
    }

    func testAFutureTimestampCountsAsToday() {
        let groups = SessionListGrouping.groups([session("skewed", daysAgo: -2)], now: now, calendar: calendar)
        XCTAssertEqual(groups.map(\.bucket), [.today])
    }

    func testDayBoundaryFollowsTheInjectedTimeZone() {
        // 23:30 Berlin on the 17th is still the 17th there but already the 18th in Tokyo.
        let instant = calendar.date(from: DateComponents(year: 2026, month: 3, day: 17, hour: 23, minute: 30))!
        let chat = SessionSummary(
            id: "edge",
            title: "edge",
            updatedAt: instant.timeIntervalSince1970 * 1000,
            messageCount: 1,
            projectName: nil,
            workspaceRoot: nil
        )
        var tokyo = Calendar(identifier: .gregorian)
        tokyo.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        let nowTokyo = tokyo.date(from: DateComponents(year: 2026, month: 3, day: 18, hour: 12))!
        XCTAssertEqual(SessionListGrouping.bucket(for: chat, now: now, calendar: calendar), .yesterday)
        XCTAssertEqual(SessionListGrouping.bucket(for: chat, now: nowTokyo, calendar: tokyo), .today)
    }
}
