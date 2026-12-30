import XCTest
@testable import Mokun

final class GlobalSearchScopeTests: XCTestCase {
    func testTabCyclesEverywhereWorkspaceArchive() {
        XCTAssertEqual(GlobalSearchScope.all.cycled(hasWorkspace: true), .workspace)
        XCTAssertEqual(GlobalSearchScope.workspace.cycled(hasWorkspace: true), .archived)
        XCTAssertEqual(GlobalSearchScope.archived.cycled(hasWorkspace: true), .all)
    }

    func testShiftTabCyclesBackwards() {
        XCTAssertEqual(GlobalSearchScope.all.cycled(hasWorkspace: true, backward: true), .archived)
        XCTAssertEqual(GlobalSearchScope.archived.cycled(hasWorkspace: true, backward: true), .workspace)
    }

    func testWithoutAWorkspaceTheMiddleScopeIsSkipped() {
        XCTAssertEqual(GlobalSearchScope.all.cycled(hasWorkspace: false), .archived)
        XCTAssertEqual(GlobalSearchScope.archived.cycled(hasWorkspace: false), .all)
        XCTAssertEqual(GlobalSearchScope.workspace.cycled(hasWorkspace: false), .all)
    }

    func testABarePostMeansEverywhere() {
        XCTAssertEqual(GlobalSearchScope.requested(by: Notification(name: .mokunSearchEverything)), .all)
        XCTAssertEqual(
            GlobalSearchScope.requested(by: Notification(name: .mokunSearchEverything, object: GlobalSearchScope.archived)),
            .archived
        )
    }

    func testKindChipsMapToTheRuntimesKinds() {
        XCTAssertNil(GlobalSearchKindFilter.all.kinds)
        XCTAssertEqual(GlobalSearchKindFilter.chats.kinds, [.chat])
        XCTAssertEqual(GlobalSearchKindFilter.projects.kinds, [.project])
        XCTAssertEqual(GlobalSearchKindFilter.files.kinds, [.artifact])
    }

    func testTheFilesTabNeedsACodeProjectAndStandsBesideAllOnItsOwn() {
        XCTAssertEqual(GlobalSearchKindFilter.offered(nil, text: true), [.all, .chats, .projects, .files, .text])
        XCTAssertEqual(GlobalSearchKindFilter.offered(inventory([.all], [.chat]), text: true), [.all, .text])
        XCTAssertEqual(GlobalSearchKindFilter.offered(inventory([.all], [.chat])), [])
        let post = Notification(name: .mokunSearchEverything, object: GlobalSearchKindFilter.text)
        XCTAssertEqual(GlobalSearchKindFilter.requested(by: post), .text)
    }

    func testEveryMatchingLineIsARowOfItsOwn() {
        let line = { WorkspaceTextMatches.Line(line: $0, text: "mix()", ranges: [[0, 3]]) }
        let found = WorkspaceTextMatches(files: [
            .init(path: "src/tint.ts", matches: [line(2), line(9)]), .init(path: "src/zoom.ts", matches: [line(2)])
        ])
        XCTAssertEqual(
            GlobalSearchCatalog.rows(found).map(\.id),
            ["line:2:src/tint.ts", "line:9:src/tint.ts", "line:2:src/zoom.ts"]
        )
    }

    // MARK: What exists (runtime inventory)

    private func inventory(_ scopes: Set<GlobalSearchScope>, _ kinds: Set<GlobalSearchHit.Kind>) -> GlobalSearchInventory {
        GlobalSearchInventory(scopes: scopes, kinds: kinds)
    }

    func testUnknownInventoryOffersEverything() {
        XCTAssertEqual(GlobalSearchScope.available(hasWorkspace: true), [.all, .workspace, .archived])
        XCTAssertEqual(GlobalSearchKindFilter.offered(nil), [.all, .chats, .projects, .files])
    }

    func testScopesNarrowToTheInventoryAndKeepTheirOrder() {
        XCTAssertEqual(
            GlobalSearchScope.available(hasWorkspace: true, inventory: inventory([.archived, .all, .workspace], [])),
            [.all, .workspace, .archived]
        )
        XCTAssertEqual(
            GlobalSearchScope.available(hasWorkspace: true, inventory: inventory([.all, .workspace], [])),
            [.all, .workspace]
        )
        XCTAssertEqual(GlobalSearchScope.available(hasWorkspace: true, inventory: inventory([.workspace], [])), [.workspace])
        // A scope the client cannot show (no workspace) never comes back, and the list is never empty.
        XCTAssertEqual(GlobalSearchScope.available(hasWorkspace: false, inventory: inventory([.workspace], [])), [.all, .archived])
    }

    func testOneScopeHidesTheControlAndTabCyclingStays() {
        let only = inventory([.workspace], [])
        XCTAssertFalse(GlobalSearchScope.showsControl(GlobalSearchScope.available(hasWorkspace: true, inventory: only)))
        XCTAssertTrue(GlobalSearchScope.showsControl([.all, .archived]))
        XCTAssertEqual(GlobalSearchScope.all.cycled(hasWorkspace: true, inventory: only), .workspace)
        XCTAssertEqual(
            GlobalSearchScope.all.cycled(hasWorkspace: true, inventory: inventory([.all, .archived], [])),
            .archived
        )
    }

    func testAScopeNoLongerOfferedFallsBackToTheFirstOffered() {
        XCTAssertEqual(GlobalSearchScope.shown(.archived, in: [.all, .workspace]), .all)
        XCTAssertEqual(GlobalSearchScope.shown(.all, in: [.workspace]), .workspace)
        XCTAssertEqual(GlobalSearchScope.shown(.workspace, in: [.all, .workspace]), .workspace)
    }

    func testKindTabsOnlyForWhatExistsAndNoneBelowTwoKinds() {
        XCTAssertEqual(GlobalSearchKindFilter.offered(inventory([], [])), [])
        XCTAssertEqual(GlobalSearchKindFilter.offered(inventory([], [.chat])), [])
        XCTAssertEqual(GlobalSearchKindFilter.offered(inventory([], [.chat, .artifact])), [.all, .chats, .files])
        XCTAssertEqual(
            GlobalSearchKindFilter.offered(inventory([], [.artifact, .project, .chat])),
            [.all, .chats, .projects, .files]
        )
        XCTAssertEqual(GlobalSearchKindFilter.projects.shown(in: [.all, .chats, .files]), .all)
        XCTAssertEqual(GlobalSearchKindFilter.chats.shown(in: [.all, .chats, .files]), .chats)
    }

    func testInventoryDecodesTheWireAndDropsUnknownValues() {
        let wire: [String: Any] = ["scopes": ["all", "bogus"], "kinds": ["chat", "artifact", 3]]
        XCTAssertEqual(GlobalSearchInventory(wire: wire), inventory([.all], [.chat, .artifact]))
        XCTAssertNil(GlobalSearchInventory(wire: nil))
        XCTAssertNil(GlobalSearchInventory(wire: ["scopes": ["all"]]))
    }

    func testAFileOfTheOpenWorkspaceIsAHitWithoutAProject() {
        var wire: [String: Any] = [
            "kind": "artifact", "id": "/work/atlas/src/tint.ts", "title": "tint.ts", "path": "src/tint.ts",
            "area": "workspace", "absolutePath": "/work/atlas/src/tint.ts"
        ]
        XCTAssertEqual(GlobalSearchHit(wire: wire, kind: .artifact)?.area, .workspace)
        wire["area"] = "session"
        XCTAssertNil(GlobalSearchHit(wire: wire, kind: .artifact), "a delivered file names its project")
    }
}
