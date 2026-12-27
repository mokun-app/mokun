import XCTest
@testable import MokunCompanion

/// The phone's project list comes from the Mac's catalog: a deleted project leaves no group and no chats.
final class ChatProjectCatalogTests: XCTestCase {
    private func rows(_ json: String) throws -> [SessionSummary] {
        try JSONDecoder().decode([SessionSummary].self, from: Data(json.utf8))
    }

    private let chats = #"""
    [{"id":"a","projectId":"trip","projectName":"Old trip name","updatedAt":30},
     {"id":"b","projectId":"gone","projectName":"Deleted","updatedAt":50},
     {"id":"c","updatedAt":10},
     {"id":"d","projectId":"land","projectName":"Landing","projectDesign":true,"updatedAt":20}]
    """#

    private let catalog = [
        ChatProjectEntry(id: "trip", name: "Trip", workspaceRoot: "/p/trip", icon: "airplane", color: "teal", pinned: true),
        ChatProjectEntry(id: "empty", name: "Fresh", workspaceRoot: "/p/empty"),
        ChatProjectEntry(id: "land", name: "Landing", isDesign: true),
    ]

    func testChatsOfADeletedProjectAreNotListed() throws {
        let kept = ChatProjectCatalog.reconcile(try rows(chats), catalog: catalog)
        XCTAssertEqual(kept.map(\.id), ["a", "c"])
    }

    func testAChatCarriesItsProjectsCurrentNameAndLook() throws {
        let kept = ChatProjectCatalog.reconcile(try rows(chats), catalog: catalog)
        XCTAssertEqual(kept.first?.projectName, "Trip")
        XCTAssertEqual(kept.first?.projectIcon, "airplane")
        XCTAssertEqual(kept.first?.projectPinned, true)
    }

    func testWithoutACatalogOnlyDesignChatsDrop() throws {
        let kept = ChatProjectCatalog.reconcile(try rows(chats), catalog: nil)
        XCTAssertEqual(kept.map(\.id), ["a", "b", "c"])
    }

    func testGroupsFollowTheCatalogKeepEmptyProjectsAndHoldNoSharedSpace() throws {
        let kept = ChatProjectCatalog.reconcile(try rows(chats), catalog: catalog)
        let groups = ChatProjectCatalog.groups(sessions: kept, catalog: catalog)
        XCTAssertEqual(groups.map(\.id), ["trip", "empty"])
        XCTAssertEqual(groups[0].workspaceRoot, "/p/trip")
        XCTAssertTrue(groups[1].sessions.isEmpty)
    }

    func testGroupsWithoutACatalogFallBackToTheChatsOfAProject() throws {
        let kept = ChatProjectCatalog.reconcile(try rows(chats), catalog: nil)
        let groups = ChatProjectCatalog.groups(sessions: kept, catalog: nil)
        XCTAssertEqual(Set(groups.map(\.id)), ["trip", "gone"])
    }

    func testPinnedProjectsLeadThenTheMostRecent() throws {
        let sessions = try rows(#"""
        [{"id":"a","projectId":"quiet","updatedAt":10},{"id":"b","projectId":"busy","updatedAt":90},
         {"id":"c","projectId":"fav","updatedAt":5},{"id":"d","projectId":"default-chat","updatedAt":99}]
        """#)
        let entries = [
            ChatProjectEntry(id: "quiet", name: "Quiet"), ChatProjectEntry(id: "busy", name: "Busy"),
            ChatProjectEntry(id: "fav", name: "Fav", pinned: true),
            ChatProjectEntry(id: "default-chat", name: "Chats", workspaceRoot: "/shared"),
        ]
        let groups = ChatProjectCatalog.groups(sessions: sessions, catalog: entries)
        XCTAssertEqual(groups.map(\.id), ["fav", "busy", "quiet"])
    }

    func testTheMacsOrderWinsOverRecentActivity() throws {
        let reply = Data(#"""
        {"result":{"projects":[{"id":"fav","name":"Fav","pinned":true,"order":0},
          {"id":"quiet","name":"Quiet","order":1},{"id":"busy","name":"Busy","order":2}]}}
        """#.utf8)
        let entries = try XCTUnwrap(ChatProjectEntry.decodeList(reply: reply))
        XCTAssertEqual(entries.map(\.order), [0, 1, 2])
        let sessions = try rows(#"""
        [{"id":"a","projectId":"quiet","updatedAt":10},{"id":"b","projectId":"busy","updatedAt":90},
         {"id":"c","projectId":"fav","updatedAt":5}]
        """#)
        let groups = ChatProjectCatalog.groups(sessions: sessions, catalog: entries)
        XCTAssertEqual(groups.map(\.id), ["fav", "quiet", "busy"])
    }

    func testArchivedProjectsLeaveTheListAndAreReachableOnTheirOwn() throws {
        let sessions = try rows(#"[{"id":"a","projectId":"old","updatedAt":10},{"id":"b","projectId":"trip","updatedAt":5}]"#)
        let entries = [
            ChatProjectEntry(id: "trip", name: "Trip"),
            ChatProjectEntry(id: "old", name: "Old", archived: true),
            ChatProjectEntry(id: "zed", name: "Zed", archived: true),
        ]
        XCTAssertEqual(ChatProjectCatalog.groups(sessions: sessions, catalog: entries).map(\.id), ["trip"])
        let archived = ChatProjectCatalog.archivedGroups(sessions: sessions, catalog: entries)
        XCTAssertEqual(archived.map(\.id), ["old", "zed"])
        XCTAssertTrue(archived.allSatisfy(\.archived))
        XCTAssertEqual(archived[0].sessions.map(\.id), ["a"])
        XCTAssertTrue(ChatProjectCatalog.archivedGroups(sessions: sessions, catalog: nil).isEmpty)
    }

    func testTheSharedChatSpaceIsNeverAProject() throws {
        let entries = [ChatProjectEntry(id: "default-chat", name: "Chats", archived: true)]
        XCTAssertTrue(ChatProjectCatalog.groups(sessions: [], catalog: entries).isEmpty)
        XCTAssertTrue(ChatProjectCatalog.archivedGroups(sessions: [], catalog: entries).isEmpty)
    }

    func testCatalogReplyDecodesAndSkipsABrokenRow() throws {
        let reply = Data(#"""
        {"result":{"projects":[{"id":"p1","name":"One","pinned":true,"design":{"outputType":"web"}},{"name":"no id"},
          {"id":"p2","name":"Two","archived":true,"summary":" Plan the trip ","documentCount":3,"instructionMarker":"Instructions",
           "workingFolder":{"path":"/p/two","label":"two","createdAt":1}}]}}
        """#.utf8)
        let entries = try XCTUnwrap(ChatProjectEntry.decodeList(reply: reply))
        XCTAssertEqual(entries.map(\.id), ["p1", "p2"])
        XCTAssertTrue(entries[0].isDesign)
        XCTAssertFalse(entries[1].isDesign)
        XCTAssertFalse(entries[0].archived)
        XCTAssertTrue(entries[1].archived)
        XCTAssertEqual(entries[1].purpose, "Plan the trip")
        XCTAssertEqual(entries[1].fileCount, 3)
        XCTAssertTrue(entries[1].hasInstructions)
        XCTAssertEqual(entries[0].fileCount, 0)
        XCTAssertFalse(entries[0].hasInstructions)
    }

    func testTheCatalogAsksForArchivedProjectsToo() {
        XCTAssertEqual(ChatProjectCatalog.listParams["includeArchivedProjects"] as? Bool, true)
    }

    func testSearchDropsHitsOfADeletedProject() throws {
        let reply = Data(#"""
        {"result":{"query":"x",
          "chats":[{"kind":"chat","id":"s1","title":"A","projectId":"gone"},{"kind":"chat","id":"s2","title":"B","projectId":"trip"}],
          "projects":[{"kind":"project","id":"gone","title":"Old"},{"kind":"project","id":"trip","title":"Trip"}],
          "artifacts":[]}}
        """#.utf8)
        let result = try XCTUnwrap(CompanionSearchResult.decode(reply: reply))
        let kept = ChatProjectCatalog.withoutDeleted(result, catalog: catalog)
        XCTAssertEqual(kept.chats.map(\.id), ["s2"])
        XCTAssertEqual(kept.projects.map(\.id), ["trip"])
    }
}
