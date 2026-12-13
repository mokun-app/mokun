import XCTest
@testable import Mokun

@MainActor
final class DesignOpenViewTests: XCTestCase {
    private func unit(_ name: String, pages count: Int, kind: DesignUnitKind = .page) -> DesignPreviewUnit {
        let pages = (0..<count).map {
            DesignPreviewPage(
                sessionId: "chat-1", ref: "artifacts/\(name)/p\($0).html", absolutePath: "/x/\(name)/p\($0).html",
                title: nil, modifiedAt: 1
            )
        }
        return DesignPreviewUnit(sessionId: "chat-1", unit: "artifacts/\(name)", modifiedAt: 1, pages: pages, exports: nil, kind: kind)
    }

    func testOneDeckOpensOnItsSlidesOnePageLargeOneFilmWithItsTimeline() {
        XCTAssertEqual(DesignOpenView.of([unit("talk", pages: 1, kind: .deck)]), .deck)
        XCTAssertEqual(DesignOpenView.of([unit("landing", pages: 1)]), .page)
        XCTAssertEqual(DesignOpenView.of([unit("reel", pages: 1, kind: .film)]), .film)
    }

    func testAWebsiteOfSeveralPagesOrSeveralVariantsOpensOnTheBoard() {
        XCTAssertEqual(DesignOpenView.of([unit("site", pages: 4)]), .board)
        XCTAssertEqual(DesignOpenView.of([unit("talk", pages: 2, kind: .deck)]), .board)
    }

    func testSeveralDifferentThingsOpenOnTheBoard() {
        XCTAssertEqual(DesignOpenView.of([unit("talk", pages: 1, kind: .deck), unit("landing", pages: 1)]), .board)
        XCTAssertEqual(DesignOpenView.of([unit("a", pages: 1), unit("b", pages: 1)]), .board)
    }

    func testADesignWithoutAPageOpensNothing() {
        XCTAssertNil(DesignOpenView.of([]))
        XCTAssertNil(DesignOpenView.of([unit("empty", pages: 0)]))
        XCTAssertEqual(DesignOpenView.of([unit("empty", pages: 0), unit("talk", pages: 1, kind: .deck)]), .deck)
    }

    func testTheRuntimesKindIsReadAndAnUnknownOneIsAPage() {
        func kind(_ wire: String?) -> DesignUnitKind? {
            var unit: [String: Any] = [
                "unit": "artifacts/a", "sessionId": "chat-1",
                "pages": [["ref": "artifacts/a/a.html", "absolutePath": "/a.html"]]
            ]
            if let wire { unit["kind"] = wire }
            return DesignPreviewUnit.decodeList(["units": [unit]]).first?.kind
        }
        XCTAssertEqual(kind("deck"), .deck)
        XCTAssertEqual(kind("film"), .film)
        XCTAssertEqual(kind("page"), .page)
        XCTAssertEqual(kind("poster"), .page)
        XCTAssertEqual(kind(nil), .page, "an older runtime names none")
    }

    func testTheFirstListingOfADesignOpensTheBoardOnlyWhenItsContentAsksForIt() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: UserDefaults(suiteName: UUID().uuidString) ?? .standard)
        store.client = client
        store.open("p1")
        store.applyFirstListing([unit("site", pages: 3)])
        XCTAssertTrue(store.isBoardOpen)

        store.open("p2")
        XCTAssertFalse(store.isBoardOpen, "another design closes the board")
        store.applyFirstListing([unit("talk", pages: 1, kind: .deck)])
        XCTAssertFalse(store.isBoardOpen, "one deck opens on its slides")
    }
}
