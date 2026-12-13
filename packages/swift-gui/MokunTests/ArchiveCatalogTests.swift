import XCTest
@testable import Mokun

final class ArchiveCatalogTests: XCTestCase {
    private func hit(_ id: String, project: String?) -> GlobalSearchHit {
        var wire: [String: Any] = ["kind": "chat", "id": id, "title": "Chat \(id)", "archived": true]
        if let project { wire["projectName"] = project }
        return GlobalSearchHit(wire: wire, kind: .chat)!
    }

    func testProjectChipsAreUniqueInFirstSeenOrder() {
        let hits = [hit("1", project: "Atlas"), hit("2", project: "Birch"), hit("3", project: "Atlas"), hit("4", project: nil)]
        XCTAssertEqual(ArchiveCatalog.projectNames(hits), ["Atlas", "Birch"])
    }

    func testFilterKeepsTheRuntimeOrderAndNilMeansAllProjects() {
        let hits = [hit("1", project: "Atlas"), hit("2", project: "Birch"), hit("3", project: "Atlas")]
        XCTAssertEqual(ArchiveCatalog.filtered(hits, project: nil).map(\.hitId), ["1", "2", "3"])
        XCTAssertEqual(ArchiveCatalog.filtered(hits, project: "Atlas").map(\.hitId), ["1", "3"])
        XCTAssertTrue(ArchiveCatalog.filtered(hits, project: "Gone").isEmpty)
    }

    func testSelectionDropsRowsThatLeftThePage() {
        let hits = [hit("1", project: "Atlas"), hit("2", project: "Atlas")]
        let selection: Set<String> = [hits[0].id, "chat:restored-elsewhere"]
        XCTAssertEqual(ArchiveCatalog.pruned(selection, to: hits), [hits[0].id])
    }

    func testWireCarriesArchivedAtAndMatchType() {
        let wire: [String: Any] = [
            "kind": "chat", "id": "c1", "title": "Invented", "archived": true,
            "archivedAt": 1_800_000_000_000.0, "matchType": "semantic",
        ]
        let parsed = GlobalSearchHit(wire: wire, kind: .chat)
        XCTAssertEqual(parsed?.archivedAt, 1_800_000_000_000)
        XCTAssertEqual(parsed?.isSemantic, true)
        XCTAssertNil(hit("2", project: nil).archivedAt)
    }
}
