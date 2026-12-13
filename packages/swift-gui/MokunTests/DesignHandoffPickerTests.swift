import XCTest
@testable import Mokun

@MainActor
final class DesignHandoffPickerTests: XCTestCase {
    private func recent(_ path: String, _ minutesAgo: Double) -> RecentProjectsStore.RecentProject {
        RecentProjectsStore.RecentProject(
            id: UUID(), path: path, name: URL(fileURLWithPath: path).lastPathComponent,
            lastOpened: Date(timeIntervalSince1970: 10_000 - minutesAgo * 60)
        )
    }

    func testTheCurrentCodeFolderLeadsThenRecentsMostRecentFirstOncePerFolder() {
        let targets = DesignHandoffTarget.list(
            recents: [recent("/Users/me/old", 30), recent("/Users/me/app", 1), recent("/Users/me/site", 5)],
            currentPath: "/Users/me/site/",
            home: "/Users/me",
            exists: { _ in true }
        )
        XCTAssertEqual(targets.map(\.path), ["/Users/me/site", "/Users/me/app", "/Users/me/old"])
        XCTAssertEqual(targets.map(\.isCurrent), [true, false, false])
        XCTAssertEqual(targets.first?.name, "site")
        XCTAssertEqual(targets.first?.displayPath, "~/site")
    }

    func testFoldersThatAreGoneAreLeftOut() {
        let targets = DesignHandoffTarget.list(
            recents: [recent("/gone", 1), recent("/here", 2)],
            currentPath: "/gone-too",
            home: "/Users/me",
            exists: { $0 == "/here" }
        )
        XCTAssertEqual(targets.map(\.path), ["/here"])
        XCTAssertEqual(targets.first?.isCurrent, false)
    }

    func testTheHomeFolderShortensOnlyAsAWholePathSegment() {
        XCTAssertEqual(DesignHandoffTarget.abbreviated("/Users/me/Developer/mokun", home: "/Users/me/"), "~/Developer/mokun")
        XCTAssertEqual(DesignHandoffTarget.abbreviated("/Users/me", home: "/Users/me"), "~")
        XCTAssertEqual(DesignHandoffTarget.abbreviated("/Users/meta/x", home: "/Users/me"), "/Users/meta/x")
        XCTAssertEqual(DesignHandoffTarget.abbreviated("/Volumes/x", home: "/Users/me"), "/Volumes/x")
    }

    func testArrowKeysMoveTheHighlightAndHoldAtTheEnds() {
        let targets = DesignHandoffTarget.list(
            recents: [recent("/a", 1), recent("/b", 2), recent("/c", 3)],
            currentPath: nil,
            home: "/Users/me",
            exists: { _ in true }
        )
        var picker = DesignHandoffPicker(projectId: "p1", targets: targets)
        XCTAssertEqual(picker.selection, "/a", "the first row is highlighted, so Return continues at once")
        picker.moveSelection(by: -1)
        XCTAssertEqual(picker.selection, "/a")
        picker.moveSelection(by: 1)
        picker.moveSelection(by: 1)
        picker.moveSelection(by: 1)
        XCTAssertEqual(picker.selection, "/c")
        XCTAssertEqual(picker.selectedTarget?.name, "c")

        var empty = DesignHandoffPicker(projectId: "p1", targets: [])
        empty.moveSelection(by: 1)
        XCTAssertNil(empty.selection)
    }

    func testTheHandoffDecodesWithoutAnEchoedTarget() {
        let echoed = DesignHandoff.decode(
            ["success": true, "dir": "/w/.mokun/design-handoff/x", "target": "/w", "prompt": "Build it", "designs": 3],
            requestedTarget: "/asked"
        )
        XCTAssertEqual(echoed, DesignHandoff(dir: "/w/.mokun/design-handoff/x", target: "/w", prompt: "Build it", designs: 3))
        let older = DesignHandoff.decode(["success": true, "dir": "/d", "prompt": "Build it"], requestedTarget: "/asked")
        XCTAssertEqual(older?.target, "/asked")
        XCTAssertNil(DesignHandoff.decode(["success": true, "dir": "/d"], requestedTarget: "/asked"))
    }
}
