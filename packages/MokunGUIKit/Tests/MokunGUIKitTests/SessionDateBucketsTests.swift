import XCTest
@testable import MokunGUIKit

final class SessionDateBucketsTests: XCTestCase {
    private struct Row { let id: String; let pinned: Bool; let daysAgo: Int }

    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }
    private var now: Date { Date(timeIntervalSince1970: 1_700_000_000) }

    private func groups(_ rows: [Row]) -> [(bucket: SessionDateBucket, items: [Row])] {
        SessionDateBucket.groups(
            rows, now: now, calendar: calendar,
            isPinned: \.pinned,
            updated: { now.addingTimeInterval(-Double($0.daysAgo) * 86_400) }
        )
    }

    func testBucketsFollowCalendarDaysAndPinnedLeads() {
        let rows = [
            Row(id: "p", pinned: true, daysAgo: 30), Row(id: "t", pinned: false, daysAgo: 0),
            Row(id: "y", pinned: false, daysAgo: 1), Row(id: "w", pinned: false, daysAgo: 7),
            Row(id: "o", pinned: false, daysAgo: 8)
        ]
        XCTAssertEqual(groups(rows).map(\.bucket), [.pinned, .today, .yesterday, .previousWeek, .older])
    }

    func testEmptyBucketsAreOmittedAndOrderInsideAGroupIsKept() {
        let rows = [Row(id: "b", pinned: false, daysAgo: 0), Row(id: "a", pinned: false, daysAgo: 0)]
        let result = groups(rows)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result[0].items.map(\.id), ["b", "a"])
        XCTAssertTrue(groups([]).isEmpty)
    }

    func testAFutureTimestampCountsAsToday() {
        XCTAssertEqual(groups([Row(id: "x", pinned: false, daysAgo: -2)]).map(\.bucket), [.today])
    }
}
