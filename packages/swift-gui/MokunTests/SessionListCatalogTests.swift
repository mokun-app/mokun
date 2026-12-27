import XCTest
@testable import Mokun

final class SessionListCatalogTests: XCTestCase {
    func testScopedDropsForeignWorkspaceRows() {
        let mine = summary(id: "a", root: "/tmp/project-a")
        let foreign = summary(id: "b", root: "/tmp/project-b")
        let scoped = SessionListCatalog.scoped(
            [mine, foreign],
            workspaceRoot: "/tmp/project-a",
            liveSessionId: "live"
        )
        XCTAssertEqual(scoped.map(\.id), ["a"])
    }

    func testScopedKeepsOnlyTheUnstampedLiveRow() {
        let unstamped = summary(id: "live", root: nil)
        let stray = summary(id: "stray", root: nil)
        let scoped = SessionListCatalog.scoped(
            [unstamped, stray],
            workspaceRoot: "/tmp/project-a",
            liveSessionId: "live"
        )
        XCTAssertEqual(scoped.map(\.id), ["live"])
    }

    func testSortedForSidebarIsNewestFirst() {
        let older = summary(id: "old", root: "/tmp/p", updatedAt: 1_700_000_000_000)
        let newer = summary(id: "new", root: "/tmp/p", updatedAt: 1_800_000_000_000)
        XCTAssertEqual(
            SessionListCatalog.sortedForSidebar([older, newer]).map(\.id),
            ["new", "old"]
        )
    }

    func testSortedForSidebarBreaksTiesDeterministically() {
        // `sorted(by:)` is not documented as stable — equal timestamps must not
        // be free to swap places between renders.
        let a = summary(id: "aaa", root: "/tmp/p", updatedAt: 1_800_000_000_000)
        let b = summary(id: "bbb", root: "/tmp/p", updatedAt: 1_800_000_000_000)
        XCTAssertEqual(SessionListCatalog.sortedForSidebar([a, b]).map(\.id), ["aaa", "bbb"])
        XCTAssertEqual(SessionListCatalog.sortedForSidebar([b, a]).map(\.id), ["aaa", "bbb"])
    }

    // MARK: Shared fixture (contracts/session-list-order.json, also read by the runtime)

    func testSidebarOrderAgreesWithTheRuntimeContract() throws {
        struct Contract: Decodable {
            let rows: [SessionSummary]
            let expected: [String]
        }
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/session-list-order.json"))
        let contract = try JSONDecoder().decode(Contract.self, from: data)
        XCTAssertFalse(contract.expected.isEmpty)
        for rows in [contract.rows, Array(contract.rows.reversed())] {
            XCTAssertEqual(SessionListCatalog.sortedForSidebar(rows).map(\.id), contract.expected)
        }
    }

    func testRowsRaiseTheLiveChatToItsLatestMessageTime() {
        let stale = summary(id: "live", root: "/tmp/p", updatedAt: 1_700_000_000_000)
        let other = summary(id: "other", root: "/tmp/p", updatedAt: 1_750_000_000_000)
        let rows = SessionListCatalog.rows(
            [stale, other],
            inputs: inputs(live: "live", liveLatestUserTurnMillis: 1_800_000_000_000)
        )
        XCTAssertEqual(rows.map(\.id), ["live", "other"])
    }

    func testRowsDoNotInventRecencyForAMerelySelectedChat() {
        let old = summary(id: "live", root: "/tmp/p", updatedAt: 1_700_000_000_000)
        let newer = summary(id: "other", root: "/tmp/p", updatedAt: 1_750_000_000_000)
        let rows = SessionListCatalog.rows(
            [old, newer],
            inputs: inputs(live: "live", liveLatestUserTurnMillis: 1_700_000_000_000)
        )
        XCTAssertEqual(rows.map(\.id), ["other", "live"])
    }

    func testRowsAddTheLiveChatBeforeTheServerListHasIt() {
        let rows = SessionListCatalog.rows(
            [],
            inputs: inputs(live: "live", liveLatestUserTurnMillis: 1_800_000_000_000, hasRealContent: true)
        )
        XCTAssertEqual(rows.map(\.id), ["live"])
    }

    func testRowsStayEmptyWithoutALiveSession() {
        XCTAssertTrue(
            SessionListCatalog.rows([summary(id: "a", root: "/tmp/p")], inputs: inputs(live: "")).isEmpty
        )
    }

    func testRowsPutPinnedFirstAndLeaveArchivedOut() {
        let pinned = filed(summary(id: "pinned", root: "/tmp/p", updatedAt: 1_600_000_000_000), pinnedAt: 5)
        let recent = summary(id: "recent", root: "/tmp/p", updatedAt: 1_800_000_000_000)
        let archived = filed(summary(id: "archived", root: "/tmp/p", updatedAt: 1_900_000_000_000), archivedAt: 9)
        let rows = SessionListCatalog.rows([recent, archived, pinned], inputs: inputs(live: "recent"))
        XCTAssertEqual(rows.map(\.id), ["pinned", "recent"])
    }

    func testArchivedCountCoversOnlyTheServedWorkspace() {
        let kept = summary(id: "kept", root: "/tmp/p")
        let filedHere = filed(summary(id: "here", root: "/tmp/p"), archivedAt: 4)
        let filedThere = filed(summary(id: "there", root: "/tmp/q"), archivedAt: 5)
        let count = SessionListCatalog.archivedCount([kept, filedHere, filedThere], inputs: inputs(live: "kept"))
        XCTAssertEqual(count, 1)
        XCTAssertEqual(SessionListCatalog.archivedCount([kept], inputs: inputs(live: "kept")), 0)
    }

    func testArchiveRowShowsOnlyWithArchivedChatsOrWhileThePageIsOpen() {
        let show = SessionListCatalog.showsArchiveRow
        XCTAssertFalse(show(true, 0, false))
        XCTAssertTrue(show(true, 3, false))
        XCTAssertTrue(show(true, 0, true))
        XCTAssertFalse(show(false, 3, true))
    }

    func testArchivedLiveChatIsNotReaddedAsASyntheticRow() {
        let live = filed(summary(id: "live", root: "/tmp/p"), archivedAt: 3)
        let rows = SessionListCatalog.rows(
            [live],
            inputs: inputs(live: "live", liveLatestUserTurnMillis: 1_900_000_000_000, hasRealContent: true)
        )
        XCTAssertTrue(rows.isEmpty)
    }

    func testFiledCopyKeepsTimestampsAndDecodesMissingFieldsAsUnfiled() throws {
        let row = summary(id: "a", root: "/tmp/p").filed(archived: true, now: 7)
        XCTAssertEqual(row.archivedAt, 7)
        XCTAssertEqual(row.filed(archived: true, now: 99).archivedAt, 7)
        XCTAssertNil(row.filed(archived: false).archivedAt)
        let legacy = try JSONDecoder().decode(
            SessionSummary.self,
            from: Data(#"{"id":"x","updatedAt":1,"messageCount":1}"#.utf8)
        )
        XCTAssertFalse(legacy.isArchived)
        XCTAssertFalse(legacy.isPinned)
    }

    private func filed(_ row: SessionSummary, archivedAt: TimeInterval? = nil, pinnedAt: TimeInterval? = nil) -> SessionSummary {
        SessionSummary(
            id: row.id,
            title: row.title,
            updatedAt: row.updatedAt,
            messageCount: row.messageCount,
            projectName: row.projectName,
            workspaceRoot: row.workspaceRoot,
            archivedAt: archivedAt,
            pinnedAt: pinnedAt
        )
    }

    private func inputs(
        live: String,
        liveLatestUserTurnMillis: TimeInterval? = nil,
        hasRealContent: Bool = false
    ) -> SessionListCatalog.Inputs {
        SessionListCatalog.Inputs(
            workspaceRoot: "/tmp/p",
            liveSessionId: live,
            liveLatestUserTurnMillis: liveLatestUserTurnMillis,
            liveHasRealContent: hasRealContent
        )
    }

    func testAnEmptyOrBlankTitleReadsAsTheOneDefault() {
        let fallback = String(localized: "Untitled chat")
        XCTAssertEqual(SessionListCatalog.displayTitle(for: summary(id: "a", root: nil, title: "")), fallback)
        XCTAssertEqual(SessionListCatalog.displayTitle(for: summary(id: "a", root: nil, title: "  ")), fallback)
        XCTAssertEqual(SessionListCatalog.displayTitle(for: summary(id: "a", root: nil, title: "Garden plan")), "Garden plan")
    }

    private func summary(
        id: String,
        root: String?,
        updatedAt: TimeInterval = 1_800_000_000_000,
        title: String? = nil
    ) -> SessionSummary {
        SessionSummary(
            id: id,
            title: title ?? id,
            updatedAt: updatedAt,
            messageCount: 1,
            projectName: nil,
            workspaceRoot: root
        )
    }
}

/// The ⌘K palette's pure layout (`GlobalSearchCatalog`) and wire decode (`GlobalSearchResult`).
@MainActor
final class GlobalSearchCatalogTests: XCTestCase {
    private func wire() -> [String: Any] {
        [
            "query": "plan",
            "chats": [
                ["kind": "chat", "id": "s1", "title": "Garden plan", "subtitle": "", "modifiedAt": 0,
                 "projectId": "garden", "projectName": "Garden", "sessionId": "s1"],
                ["kind": "chat", "title": "no id"]
            ],
            "projects": [
                ["kind": "project", "id": "garden", "title": "Garden", "subtitle": "", "modifiedAt": 0, "chatCount": 2]
            ],
            "artifacts": [
                ["kind": "artifact", "id": "/p/plan.html", "title": "plan.html", "subtitle": "", "modifiedAt": 0,
                 "projectId": "garden", "path": "artifacts/plan/plan.html", "absolutePath": "/p/plan.html",
                 "area": "session", "sessionId": "s1", "specKind": "dashboard"],
                ["kind": "artifact", "id": "/p/x", "title": "x"]
            ]
        ]
    }

    func testDecodeDropsMalformedHits() throws {
        let result = try GlobalSearchResult.decode(wire())
        XCTAssertEqual(result.chats.map(\.hitId), ["s1"])
        XCTAssertEqual(result.projects.first?.chatCount, 2)
        XCTAssertEqual(result.artifacts.map(\.path), ["artifacts/plan/plan.html"])
        let entry = try XCTUnwrap(result.artifacts.first?.artifactEntry)
        XCTAssertEqual(entry.file.area, .session)
        XCTAssertEqual(entry.specKind, "dashboard")
        XCTAssertEqual(entry.sessionId, "s1")
    }

    func testCommandsNeedAQueryAndKeepCatalogOrder() {
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: ""), [])
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: "new"), [.newChat, .newProject])
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: "PROJ"), [.newProject, .customize])
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: "welcome"), [.onboarding])
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: "onboard"), [.onboarding], "found by the word its title leaves out")
    }

    func testIncognitoCommandIsOfferedInTheChatTabOnly() {
        XCTAssertEqual(GlobalSearchCatalog.commands(matching: "incognito"), [])
        XCTAssertEqual(
            GlobalSearchCatalog.commands(matching: "new", offersIncognito: true),
            [.newChat, .newIncognitoChat, .newProject]
        )
    }

    func testRowsLeadWithCommandsThenTheRuntimeGroups() throws {
        let result = try GlobalSearchResult.decode(wire())
        let rows = GlobalSearchCatalog.rows(result, extras: .init(commands: GlobalSearchCatalog.commands(matching: "library")))
        XCTAssertEqual(rows.map(\.group), [.commands, .chats, .projects, .artifacts])
        XCTAssertEqual(GlobalSearchCatalog.firstIndex(of: .artifacts, in: rows), 3)
        XCTAssertEqual(GlobalSearchCatalog.jumpGroups["2"], .projects)
    }

    func testSecondaryLineNamesProjectAndPassageNeverTheDate() throws {
        let result = try GlobalSearchResult.decode(wire())
        let chat = try XCTUnwrap(result.chats.first)
        XCTAssertEqual(GlobalSearchCatalog.secondary(for: chat, scope: .all), .init(lead: "Garden", text: ""))
        XCTAssertNil(GlobalSearchCatalog.secondary(for: chat, scope: .workspace))
        XCTAssertEqual(GlobalSearchCatalog.secondary(for: try XCTUnwrap(result.projects.first), scope: .all)?.text, "2 chats")
        let file = try XCTUnwrap(result.artifacts.first)
        XCTAssertEqual(GlobalSearchCatalog.secondary(for: file, scope: .all)?.lead, nil)
    }

    func testDecodeReadsRangesAndTotalsAndIgnoresMalformedPairs() throws {
        var raw = wire()
        raw["chats"] = [
            ["kind": "chat", "id": "s1", "title": "Garden plan", "subtitle": "a plan b", "modifiedAt": 0,
             "titleRanges": [[7, 11], [3]], "subtitleRanges": [[2, 6]]]
        ]
        raw["totals"] = ["chat": 12, "project": 1]
        raw["totalsAtLeast"] = ["chat"]
        let result = try GlobalSearchResult.decode(raw)
        XCTAssertEqual(result.chats.first?.titleRanges, [7..<11])
        XCTAssertEqual(result.chats.first?.subtitleRanges, [2..<6])
        XCTAssertEqual(result.totals, [.chat: 12, .project: 1])
        XCTAssertEqual(GlobalSearchCatalog.totalLabel(.chats, in: result), "12+")
        XCTAssertEqual(GlobalSearchCatalog.totalLabel(.projects, in: result), "1")
        XCTAssertNil(GlobalSearchCatalog.totalLabel(.files, in: result))
        XCTAssertNil(GlobalSearchCatalog.totalLabel(.all, in: result))
        XCTAssertEqual(try GlobalSearchResult.decode(wire()).totals, [:])
    }

    func testAllTabCapsEachGroupAndOffersShowAllOnlyBeyondTheCap() throws {
        var raw = wire()
        raw["chats"] = (1...7).map { ["kind": "chat", "id": "s\($0)", "title": "Chat \($0)", "subtitle": "", "modifiedAt": 0] }
        raw["totals"] = ["chat": 9, "project": 1]
        let result = try GlobalSearchResult.decode(raw)
        let rows = GlobalSearchCatalog.rows(result)
        XCTAssertEqual(rows.filter { $0.group == .chats }.count, GlobalSearchCatalog.groupCap + 1)
        guard case .showAll(.chats, let total, let atLeast) = rows[GlobalSearchCatalog.groupCap].content else { return XCTFail("no show-all row") }
        XCTAssertEqual(total, 9)
        XCTAssertFalse(atLeast)
        XCTAssertFalse(rows.contains { if case .showAll(.projects, _, _) = $0.content { return true } else { return false } })
        XCTAssertEqual(GlobalSearchCatalog.rows(result, tab: .chats).filter { $0.group == .chats }.count, 7)
    }

    func testRowsEndWithAutomationsSettingsAndAsk() throws {
        let result = try GlobalSearchResult.decode(wire())
        let automation = GlobalSearchAutomation(name: "daily-digest", projectId: nil, title: "Daily digest", detail: "Mails me the news", paused: false)
        XCTAssertEqual(GlobalSearchCatalog.automations(matching: "news digest", in: [automation]), [automation])
        XCTAssertEqual(GlobalSearchCatalog.automations(matching: "weekly", in: [automation]), [])
        let rows = GlobalSearchCatalog.rows(result, extras: .init(automations: [automation], ask: "plan"))
        XCTAssertEqual(rows.map(\.group), [.chats, .projects, .artifacts, .automations, .ask])
    }

    func testTimeLabelIsTheClockTodayAndTheDateLabelOtherwise() throws {
        let calendar = Calendar(identifier: .gregorian)
        let now = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 3, day: 10, hour: 15, minute: 30)))
        let morning = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 3, day: 10, hour: 9, minute: 5)))
        let older = try XCTUnwrap(calendar.date(from: DateComponents(year: 2026, month: 1, day: 2, hour: 9, minute: 5)))
        func hit(_ date: Date, archivedAt: Date? = nil) throws -> GlobalSearchHit {
            var raw: [String: Any] = ["kind": "chat", "id": "s", "title": "t", "modifiedAt": date.timeIntervalSince1970 * 1000]
            if let archivedAt { raw["archivedAt"] = archivedAt.timeIntervalSince1970 * 1000 }
            return try XCTUnwrap(GlobalSearchHit(wire: raw, kind: .chat))
        }
        let en = Locale(identifier: "en_US")
        XCTAssertEqual(GlobalSearchCatalog.timeLabel(for: try hit(morning), scope: .all, now: now, calendar: calendar, locale: en)?.contains("9:05"), true)
        XCTAssertEqual(GlobalSearchCatalog.timeLabel(for: try hit(older), scope: .all, now: now, calendar: calendar, locale: en), sidebarSessionDateLabel(for: older))
        XCTAssertEqual(
            GlobalSearchCatalog.timeLabel(for: try hit(morning, archivedAt: older), scope: .archived, now: now, calendar: calendar, locale: en),
            sidebarSessionDateLabel(for: older)
        )
        XCTAssertNil(GlobalSearchCatalog.timeLabel(for: try XCTUnwrap(GlobalSearchHit(wire: ["kind": "chat", "id": "s", "title": "t"], kind: .chat)), scope: .all))
    }

    func testHighlightMarksUTF16SpansAndSkipsOutOfRangeOnes() {
        let marked = GlobalSearchCatalog.highlighted("a😀bc", ranges: [3..<5, 4..<99])
        XCTAssertEqual(String(marked.characters), "a😀bc")
        XCTAssertEqual(marked.runs.filter { $0.backgroundColor != nil }.map { String(marked[$0.range].characters) }, ["bc"])
        XCTAssertEqual(GlobalSearchCatalog.highlighted("plain", ranges: []).runs.count, 1)
    }

    func testSidebarDateLabelNamesTodayAndYesterdayInTheLocalesOwnLanguage() throws {
        let noon = try XCTUnwrap(Calendar.current.date(bySettingHour: 12, minute: 0, second: 0, of: Date()))
        let now = noon
        let yesterday = try XCTUnwrap(Calendar.current.date(byAdding: .day, value: -1, to: noon))
        let de = makeSessionListDateFormatter(locale: Locale(identifier: "de_DE"))
        let en = makeSessionListDateFormatter(locale: Locale(identifier: "en_US"))
        XCTAssertEqual(sidebarSessionDateLabel(for: now, formatter: de), "Heute")
        XCTAssertEqual(sidebarSessionDateLabel(for: yesterday, formatter: de), "Gestern")
        XCTAssertEqual(sidebarSessionDateLabel(for: now, formatter: en), "Today")
        XCTAssertEqual(sidebarSessionDateLabel(for: yesterday, formatter: en), "Yesterday")
        let older = Date(timeIntervalSince1970: 1_700_000_000)
        XCTAssertFalse(sidebarSessionDateLabel(for: older, formatter: de).contains("Heute"))
    }

    func testStatusDotsThatStartAtDifferentTimesRingInTheSamePhase() {
        let period = MokunMotion.rippleDuration
        let base = Date(timeIntervalSinceReferenceDate: period * 1_000)
        for offset in [0.0, 0.13, 0.5, 1.05] {
            let start = base.addingTimeInterval(offset)
            let ringsAt = start.addingTimeInterval(MokunMotion.rippleLockDelay(at: start))
            let phase = ringsAt.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: period)
            XCTAssertEqual(min(phase, period - phase), 0, accuracy: 1e-6, "offset \(offset)")
            XCTAssertLessThan(MokunMotion.rippleLockDelay(at: start), period)
        }
    }

    func testMojibakeRepairRewritesOnlyTextWithTheTelltaleSequences() {
        XCTAssertEqual("J\u{C3}\u{BC}rgen".repairMojibakeIfNeeded(), "J\u{FC}rgen")
        XCTAssertEqual("Plain title".repairMojibakeIfNeeded(), "Plain title")
    }
}
