import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// The drawer's grouping, project filter, archive page order and row policy.
final class CompanionChatsListTests: XCTestCase {
    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    private func rows(_ json: String) throws -> [SessionSummary] {
        try JSONDecoder().decode([SessionSummary].self, from: Data(json.utf8))
    }

    private func ms(daysAgo: Double) -> Double { (now.timeIntervalSince1970 - daysAgo * 86_400) * 1000 }

    func testRowsRunPinnedFirstThenNewestAndArchivedChatsLeaveTheList() throws {
        let sessions = try rows("""
        [{"id":"pin","updatedAt":\(ms(daysAgo: 40)),"pinnedAt":1},
         {"id":"today","updatedAt":\(ms(daysAgo: 0))},
         {"id":"yday","updatedAt":\(ms(daysAgo: 1))},
         {"id":"week","updatedAt":\(ms(daysAgo: 4))},
         {"id":"old","updatedAt":\(ms(daysAgo: 20))},
         {"id":"gone","updatedAt":\(ms(daysAgo: 0)),"archivedAt":2}]
        """)
        let layout = ChatsListLayout.make(sessions: sessions, scope: .recents, now: now, calendar: calendar)
        XCTAssertEqual(layout.rows.map(\.id), ["pin", "today", "yday", "week", "old"])
        XCTAssertEqual(layout.archivedCount, 1)
    }

    func testTheRecentsListEveryProjectAndEachRowNamesItsOrigin() throws {
        let sessions = try rows("""
        [{"id":"loose","updatedAt":\(ms(daysAgo: 0))},
         {"id":"shared","updatedAt":\(ms(daysAgo: 0)),"projectId":"default-chat"},
         {"id":"inside","updatedAt":\(ms(daysAgo: 0)),"projectId":"p1","projectName":"Atlas","projectIcon":"airplane","projectColor":"green"},
         {"id":"code","updatedAt":\(ms(daysAgo: 0)),"projectId":"r1","kind":"code"}]
        """)
        let layout = ChatsListLayout.make(sessions: sessions, scope: .recents, now: now, calendar: calendar)
        let listed = layout.rows
        XCTAssertEqual(Set(listed.map(\.id)), ["loose", "shared", "inside", "code"])
        let origins = Dictionary(uniqueKeysWithValues: listed.map { ($0.id, ChatRowOrigin.of($0)) })
        XCTAssertEqual(origins["loose"], ChatRowOrigin.none)
        XCTAssertEqual(origins["shared"], ChatRowOrigin.none, "the generic chats are no project")
        XCTAssertEqual(origins["inside"], .project(name: "Atlas", icon: "airplane", color: "green"))
        XCTAssertEqual(origins["code"], .code)
    }

    func testProjectFilterKeepsOnlyThatProject() throws {
        let sessions = try rows("""
        [{"id":"a","updatedAt":\(ms(daysAgo: 0)),"projectId":"p1"},
         {"id":"b","updatedAt":\(ms(daysAgo: 0))},
         {"id":"c","updatedAt":\(ms(daysAgo: 0)),"projectId":"p1","archivedAt":3}]
        """)
        let atlas = ChatsListLayout.make(sessions: sessions, scope: .project("p1"), now: now, calendar: calendar)
        XCTAssertEqual(atlas.rows.map(\.id), ["a"])
        XCTAssertEqual(atlas.archivedCount, 1)
    }

    func testArchivePageListsNewestArchivedFirst() throws {
        let sessions = try rows(#"""
        [{"id":"live","updatedAt":1},
         {"id":"first","updatedAt":1,"archivedAt":10},
         {"id":"second","updatedAt":1,"archivedAt":30}]
        """#)
        XCTAssertEqual(ChatsListLayout.archived(sessions).map(\.id), ["second", "first"])
    }

    func testFullSwipeIsReversibleAndDeleteAlwaysAsks() throws {
        let live = try rows(#"[{"id":"a","updatedAt":1}]"#)[0]
        let pinned = try rows(#"[{"id":"b","updatedAt":1,"pinnedAt":2}]"#)[0]
        let filed = try rows(#"[{"id":"c","updatedAt":1,"archivedAt":2}]"#)[0]
        for session in [live, pinned, filed] {
            let trailing = ChatRowPolicy.trailingSwipe(for: session)
            XCTAssertNotEqual(trailing.first, .delete)
            XCTAssertEqual(trailing.last, .delete)
        }
        XCTAssertEqual(ChatRowPolicy.trailingSwipe(for: live).first, .archive)
        XCTAssertEqual(ChatRowPolicy.trailingSwipe(for: filed).first, .restore)
        XCTAssertEqual(ChatRowPolicy.leadingSwipe(for: live), [.pin])
        XCTAssertEqual(ChatRowPolicy.leadingSwipe(for: pinned), [.unpin])
        XCTAssertTrue(ChatRowPolicy.leadingSwipe(for: filed).isEmpty)
        XCTAssertEqual(ChatRowPolicy.contextMenu(for: filed), [.restore, .delete])
        XCTAssertEqual(ChatRowPolicy.contextMenu(for: pinned), [.rename, .unpin, .archive, .delete])
        XCTAssertTrue(ChatRowAction.delete.requiresConfirmation)
        XCTAssertFalse(ChatRowAction.archive.requiresConfirmation)
    }

    func testArchiveRowShowsOnlyForAListWithAnArchivedChat() throws {
        let none = try rows(#"[{"id":"a","title":"One"}]"#)
        XCTAssertFalse(ChatsListLayout.make(sessions: none, scope: .recents).showsArchiveRow)
        let some = try rows(#"[{"id":"a"},{"id":"b","archivedAt":5}]"#)
        let layout = ChatsListLayout.make(sessions: some, scope: .recents)
        XCTAssertTrue(layout.showsArchiveRow)
        XCTAssertEqual(layout.archivedCount, 1)
    }
}

final class CompanionPlanProgressTests: XCTestCase {
    func testFractionIsTheSettledShare() {
        let progress = TodoProgressPresentation(
            statuses: ["completed", "completed", "in_progress", "pending", "pending"], isGenerating: true)
        XCTAssertEqual(ChatInfoFacts.progressFraction(progress), 0.4, accuracy: 0.001)
        XCTAssertEqual(ChatInfoFacts.progressFraction(TodoProgressPresentation(statuses: [], isGenerating: false)), 0)
    }
}

/// The trailing age of a chat row: short, locale-driven, a date after a week.
final class CompanionChatAgeTests: XCTestCase {
    private var calendar: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(identifier: "UTC")!
        return c
    }
    private let locale = Locale(identifier: "en_US")
    private let now = Date(timeIntervalSince1970: 1_700_000_000)

    private func age(secondsAgo: Double, locale: Locale? = nil) -> String {
        ChatAge.text(for: now.addingTimeInterval(-secondsAgo), now: now, calendar: calendar, locale: locale ?? self.locale)
    }

    func testMinutesHoursAndDaysAreOneShortUnit() {
        XCTAssertEqual(age(secondsAgo: 5 * 60), "5m")
        XCTAssertEqual(age(secondsAgo: 2 * 3600 + 10), "2h")
        XCTAssertEqual(age(secondsAgo: 3 * 86_400 + 600), "3d")
    }

    func testJustNowHasNoUnitDigit() {
        XCTAssertFalse(age(secondsAgo: 10).contains(where: \.isNumber))
        XCTAssertFalse(age(secondsAgo: -30).contains(where: \.isNumber), "clock skew reads as now")
    }

    func testOlderThanAWeekIsAShortDate() {
        let text = age(secondsAgo: 20 * 86_400)
        XCTAssertTrue(text.contains("Oct"), text)
        XCTAssertFalse(text.contains("d"), text)
    }

    func testTheUnitFollowsTheLocale() {
        XCTAssertNotEqual(age(secondsAgo: 2 * 3600 + 10, locale: Locale(identifier: "ja_JP")), "2h")
    }
}
