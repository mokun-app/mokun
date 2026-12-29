import XCTest
@testable import Mokun

/// The Design tab's side of the design board: the runtime's answer, the
/// tokens the editor's host channel forwards, the pictures of the page
/// elements and what opening one does. The board itself is the shared
/// whiteboard editor (`WhiteboardHostTests` covers its host channel).
@MainActor
final class DesignBoardTests: XCTestCase {
    private func page(_ ref: String, modifiedAt: Double = 10, session: String = "s1") -> DesignPreviewPage {
        DesignPreviewPage(sessionId: session, ref: ref, absolutePath: "/p/\(ref)", title: nil, modifiedAt: modifiedAt)
    }

    private func openStore(client: DesignClientFake, pages: [DesignPreviewPage]) -> DesignTabStore {
        let store = DesignTabStore(defaults: UserDefaults(suiteName: UUID().uuidString) ?? .standard)
        store.client = client
        store.open("p1")
        store.units = [DesignPreviewUnit(sessionId: "s1", unit: "artifacts/a", modifiedAt: 10, pages: pages, exports: nil)]
        store.selectedPageId = pages.first?.id
        store.board.follow(pages: pages)
        return store
    }

    func testDecodesTheRuntimesBoardAnswer() throws {
        let info = try XCTUnwrap(DesignBoardInfo.decode([
            "success": true, "path": "library/.design-board/board.html", "revision": "r7", "created": true,
            "added": ["artifacts/a/index.html"], "missing": ["page-2", "page-3"], "omitted": 4,
            "hidden": ["s1/artifacts/a/draft.html"]
        ]))
        XCTAssertEqual(info.path, "library/.design-board/board.html")
        XCTAssertEqual(info.revision, "r7")
        XCTAssertTrue(info.created)
        XCTAssertEqual(info.added, ["artifacts/a/index.html"])
        XCTAssertEqual(info.missing.count, 2)
        XCTAssertEqual(info.omitted, 4)
        XCTAssertEqual(info.hidden, ["s1/artifacts/a/draft.html"])
        XCTAssertNil(DesignBoardInfo.decode(["success": false, "error": "no"]))
        XCTAssertNil(DesignBoardInfo.decode(["success": true]), "an answer without a path is no board")
    }

    func testAPageRefSplitsAtTheFirstSlash() {
        let split = DesignBoardStore.splitPageRef("chat-1/artifacts/flow/home.html")
        XCTAssertEqual(split?.sessionId, "chat-1")
        XCTAssertEqual(split?.ref, "artifacts/flow/home.html")
        XCTAssertNil(DesignBoardStore.splitPageRef("home.html"))
        XCTAssertNil(DesignBoardStore.splitPageRef("/artifacts/home.html"))
        XCTAssertNil(DesignBoardStore.splitPageRef("chat-1/"))
    }

    func testTheEditorPullsOnlyWhenTheRuntimeRewroteTheBoard() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        client.boardAnswer = DesignBoardInfo(path: "b", revision: "1", created: true, added: [], missing: [], omitted: 0)
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(client.boardAsks.first?.title, "Shop")
        XCTAssertEqual(store.board.boardToken, 1, "a board made now is new to the editor")
        client.boardAnswer = DesignBoardInfo(path: "b", revision: "1", created: false, added: [], missing: [], omitted: 0)
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.board.boardToken, 1, "nothing changed on the board")
        client.boardAnswer = DesignBoardInfo(path: "b", revision: "2", created: false, added: ["artifacts/a/b.html"], missing: [], omitted: 0)
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.board.boardToken, 2, "a page placed on the board")
        client.boardAnswer = DesignBoardInfo(path: "b", revision: "3", created: false, added: [], missing: ["page-1"], omitted: 2)
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.board.boardToken, 3, "a page marked gone")
        XCTAssertEqual(store.board.missingCount, 1)
        XCTAssertEqual(store.board.omittedCount, 2)
    }

    func testHidingAPageAsksTheRuntimeAndMakesTheBoardReadAgain() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        store.hidePage(page: "s1/artifacts/a/a.html")
        while store.board.refreshToken == 0 { await Task.yield() }
        XCTAssertEqual(client.hideAsks.count, 1)
        XCTAssertEqual(client.hideAsks.first?.sessionId, "s1")
        XCTAssertEqual(client.hideAsks.first?.ref, "artifacts/a/a.html")
        XCTAssertEqual(client.hideAsks.first?.hidden, true)

        client.boardAnswer = DesignBoardInfo(
            path: "b", revision: "1", created: false, added: [], missing: [], omitted: 0, hidden: []
        )
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        let before = store.board.boardToken
        client.boardAnswer = DesignBoardInfo(
            path: "b", revision: "2", created: false, added: [], missing: [], omitted: 0, hidden: ["s1/artifacts/a/a.html"]
        )
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.board.hiddenCount, 1)
        XCTAssertEqual(store.board.boardToken, before + 1, "a page taken off the board is a rewrite the editor pulls")
        await store.board.showHidden(sessionId: "s1")
        XCTAssertEqual(client.showHiddenAsks, ["s1"])
        XCTAssertEqual(store.board.refreshToken, 2)
    }

    func testAFailedHideIsShownAndStillReadsTheBoardAgain() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        client.hideFailure = "page is gone"
        await store.board.setHidden(true, page: "s1/artifacts/a/a.html")
        XCTAssertEqual(store.board.staleError, "page is gone")
        XCTAssertEqual(store.board.refreshToken, 1)
        await store.board.setHidden(true, page: "no-slash")
        XCTAssertEqual(client.hideAsks.count, 1, "a page id without a chat is not asked for")
    }

    func testAFailedFirstReadIsShownAndAFailedLaterReadKeepsTheBoard() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        client.boardFailure = "no browser"
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.board.phase, .failed("no browser"))
        client.boardFailure = nil
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertNotNil(store.board.info)
        client.boardFailure = "offline"
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertNotNil(store.board.info, "the open board keeps working from its file")
        XCTAssertEqual(store.board.staleError, "offline")
        client.boardFailure = nil
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertNil(store.board.staleError)
    }

    func testPicturesGoStaleOnlyWhenThePagesChangeAfterTheFirstListing() {
        let board = DesignBoardStore()
        let a = page("artifacts/a/a.html", modifiedAt: 1)
        board.follow(pages: [a])
        XCTAssertEqual(board.pagesToken, 0, "the first listing is what the editor's first fetch sees")
        board.follow(pages: [a])
        XCTAssertEqual(board.pagesToken, 0)
        board.follow(pages: [page("artifacts/a/a.html", modifiedAt: 2)])
        XCTAssertEqual(board.pagesToken, 1, "a page written again")
        board.follow(pages: [page("artifacts/a/a.html", modifiedAt: 2), page("artifacts/a/b.html", modifiedAt: 3)])
        XCTAssertEqual(board.pagesToken, 2, "a page added")
        board.reset()
        board.follow(pages: [a])
        XCTAssertEqual(board.pagesToken, 2, "another design starts over without telling the editor")
    }

    func testAPicturePointsAtThePagesChatAndKeepsItsDevice() async {
        let client = DesignClientFake()
        client.pictureAnswer = "QUJD"
        let store = openStore(client: client, pages: [page("artifacts/a/a.html", session: "s1")])
        let url = await store.pageThumbnail(page: "s1/artifacts/a/a.html", device: "phone")
        XCTAssertEqual(url, "data:image/jpeg;base64,QUJD")
        XCTAssertEqual(client.pictureAsks.first?.sessionId, "s1")
        XCTAssertEqual(client.pictureAsks.first?.ref, "artifacts/a/a.html")
        XCTAssertEqual(client.pictureAsks.first?.device, "phone")
        let unknown = await store.pageThumbnail(page: "s1/artifacts/a/gone.html", device: nil)
        XCTAssertNil(unknown, "a page the listing does not know yet is not asked for")
        XCTAssertEqual(client.pictureAsks.count, 1)
    }

    func testAPictureIsAskedOncePerVersionAndDevice() async {
        let client = DesignClientFake()
        let first = page("artifacts/a/a.html", modifiedAt: 10)
        let store = openStore(client: client, pages: [first])
        let ref = "s1/artifacts/a/a.html"
        let none = await store.pageThumbnail(page: ref, device: nil)
        XCTAssertNil(none, "a renderer without a browser has no picture")
        _ = await store.pageThumbnail(page: ref, device: nil)
        XCTAssertEqual(client.pictureAsks.count, 1, "no picture is an answer, not a reason to ask again")
        _ = await store.pageThumbnail(page: ref, device: "tablet")
        XCTAssertEqual(client.pictureAsks.count, 2, "each device preset is its own picture")
        store.board.follow(pages: [page("artifacts/a/a.html", modifiedAt: 99)])
        _ = await store.pageThumbnail(page: ref, device: nil)
        XCTAssertEqual(client.pictureAsks.count, 3, "a page written again is asked again")
    }

    func testAFailedPictureAskIsRetriedNotRemembered() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        client.pictureFailure = true
        let failed = await store.pageThumbnail(page: "s1/artifacts/a/a.html", device: nil)
        XCTAssertNil(failed)
        client.pictureFailure = false
        client.pictureAnswer = "QUJD"
        let retried = await store.pageThumbnail(page: "s1/artifacts/a/a.html", device: nil)
        XCTAssertNotNil(retried)
        XCTAssertEqual(client.pictureAsks.count, 2)
    }

    @MainActor
    private final class Gauge {
        var running = 0
        var peak = 0
    }

    @MainActor
    func testRendersRunAtMostTheLimitAtOnce() async {
        let pictures = DesignBoardPictures(limit: 2)
        let gauge = Gauge()
        var tasks: [Task<String?, Never>] = []
        for index in 0..<6 {
            tasks.append(Task { @MainActor in
                await pictures.picture(page: "s1/p\(index)", device: nil, modifiedAt: 1) {
                    gauge.running += 1
                    gauge.peak = max(gauge.peak, gauge.running)
                    for _ in 0..<5 { await Task.yield() }
                    gauge.running -= 1
                    return "x"
                }
            })
        }
        var results: [String?] = []
        for task in tasks { results.append(await task.value) }
        XCTAssertEqual(results.compactMap { $0 }.count, 6)
        XCTAssertEqual(gauge.peak, 2)
    }

    private let tile = CGRect(x: 40, y: 30, width: 320, height: 200)

    func testGoingIntoAPageShowsItOverTheBoardAndKeepsTheBoardOpen() {
        let client = DesignClientFake()
        let home = page("artifacts/a/home.html")
        let phone = page("artifacts/a/phone.html")
        let store = openStore(client: client, pages: [home, phone])
        store.isBoardOpen = true
        store.focusPage(page: phone.id, device: "phone", rect: tile)
        XCTAssertEqual(store.selectedPageId, phone.id)
        XCTAssertEqual(store.preview.device.id, "phone")
        XCTAssertTrue(store.isBoardOpen, "the board stays mounted under the page")
        XCTAssertEqual(store.boardZoom.stage, .entering)
        XCTAssertEqual(store.boardZoom.from, tile)
        XCTAssertTrue(store.boardZoom.boardIsInert)

        store.boardZoom.settle()
        store.boardZoom.leave()
        store.boardZoom.settle()
        XCTAssertEqual(store.boardZoom.stage, .out)
        XCTAssertTrue(store.isBoardOpen)
        XCTAssertEqual(store.selectedPageId, phone.id, "the page stays picked, the tile stays selected on the board")
        XCTAssertEqual(store.boardZoom.returns, 1)
    }

    func testGoingIntoAnUnknownPageOrWithTheBoardClosedChangesNothing() {
        let client = DesignClientFake()
        let home = page("artifacts/a/home.html")
        let phone = page("artifacts/a/phone.html")
        let store = openStore(client: client, pages: [home, phone])
        store.focusPage(page: phone.id, device: nil, rect: tile)
        XCTAssertEqual(store.selectedPageId, home.id, "no board is up to zoom out of")
        store.isBoardOpen = true
        store.focusPage(page: "s1/artifacts/a/gone.html", device: nil, rect: tile)
        XCTAssertEqual(store.selectedPageId, home.id)
        XCTAssertEqual(store.boardZoom.stage, .out)
        let device = store.preview.device.id
        store.focusPage(page: home.id, device: "watch", rect: tile)
        XCTAssertEqual(store.preview.device.id, device, "an unknown preset leaves the device alone")
    }

    func testOpeningTheBoardWithAPageOverItFallsBackToTheBoard() {
        let home = page("artifacts/a/home.html")
        let store = openStore(client: DesignClientFake(), pages: [home, page("artifacts/a/b.html")])
        store.isBoardOpen = true
        store.focusPage(page: home.id, device: nil, rect: tile)
        store.boardZoom.settle()
        store.isBoardOpen = true
        XCTAssertEqual(store.boardZoom.stage, .leaving)
        store.boardZoom.settle()
        XCTAssertTrue(store.boardZoom.boardOwnsKeys)
    }

    func testEachDesignKeepsItsDeviceAndZoom() {
        let store = openStore(client: DesignClientFake(), pages: [page("artifacts/a/home.html")])
        store.setDevice("phone")
        store.setZoom(.scale(0.5))
        store.open("p2")
        XCTAssertEqual(store.preview.device.id, "fit", "a design not viewed yet starts at the defaults")
        XCTAssertEqual(store.preview.zoom, .fit)
        store.setDevice("tablet")
        store.open(nil)
        store.open("p1")
        XCTAssertEqual(store.preview.device.id, "phone")
        XCTAssertEqual(store.preview.zoom, .scale(0.5))
        store.open("p2")
        XCTAssertEqual(store.preview.device.id, "tablet")
    }

    func testOpenInDesignForAPageOfTheOpenDesignShowsItWithoutADialog() {
        let home = page("artifacts/a/home.html")
        let other = page("artifacts/a/b.html")
        let store = openStore(client: DesignClientFake(), pages: [home, other])
        store.select(.design)
        store.isBoardOpen = true
        store.openInDesignRequest = OpenInDesignRequest(name: "b", source: .chatPage(sessionId: "s1", ref: other.ref))
        XCTAssertNil(store.openInDesignRequest)
        XCTAssertEqual(store.selectedPageId, other.id)
        XCTAssertFalse(store.isBoardOpen)

        store.openInDesignRequest = OpenInDesignRequest(name: "b", source: .chatPage(sessionId: "s9", ref: other.ref))
        XCTAssertNotNil(store.openInDesignRequest, "another chat's page asks where it goes")
        store.openInDesignRequest = nil
        store.select(.chat)
        store.openInDesignRequest = OpenInDesignRequest(name: "b", source: .chatPage(sessionId: "s1", ref: other.ref))
        XCTAssertNotNil(store.openInDesignRequest, "outside the Design tab the dialog stays")
    }

    func testEscClosesThePagesLayersThenTheZoomThenTheBoard() {
        let client = DesignClientFake()
        let home = page("artifacts/a/home.html")
        let store = openStore(client: client, pages: [home, page("artifacts/a/b.html")])
        store.isBoardOpen = true
        store.focusPage(page: home.id, device: nil, rect: tile)
        store.boardZoom.settle()
        store.select.start()

        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.select.isPicking, "the page's select mode comes off first")
        XCTAssertEqual(store.boardZoom.stage, .zoomed)
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertEqual(store.boardZoom.stage, .leaving, "then the zoom")
        store.boardZoom.settle()
        XCTAssertTrue(store.isBoardOpen)
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.isBoardOpen, "then the board")
    }

    func testTheBoardHasTheKeysOnlyWhileNoPageIsOverIt() {
        var zoom = DesignBoardZoom()
        XCTAssertFalse(zoom.boardOwnsKeys, "no board, no keys")
        zoom.open()
        XCTAssertTrue(zoom.boardOwnsKeys)
        zoom.focus(from: tile)
        XCTAssertFalse(zoom.boardOwnsKeys)
        zoom.settle()
        zoom.leave()
        XCTAssertFalse(zoom.boardOwnsKeys, "still leaving: the page owns Cmd-Z")
        zoom.settle()
        XCTAssertTrue(zoom.boardOwnsKeys)
    }

    func testAZoomIgnoresASecondDoubleClickAndEndsWithTheBoard() {
        var zoom = DesignBoardZoom()
        zoom.focus(from: tile)
        XCTAssertEqual(zoom.stage, .out, "nothing to zoom out of while the board is closed")
        zoom.open()
        zoom.focus(from: tile)
        zoom.focus(from: CGRect(x: 1, y: 1, width: 5, height: 5))
        XCTAssertEqual(zoom.from, tile)
        zoom.close()
        XCTAssertFalse(zoom.isOpen)
        XCTAssertEqual(zoom.stage, .out)
        XCTAssertNil(zoom.from)
    }

    func testTheOpeningGrowsFromTheTileInTheBoardsCoordinatesToTheWholeBoard() {
        let size = CGSize(width: 800, height: 600)
        let tile = CGRect(x: 100, y: 80, width: 200, height: 150)
        let origin = CGPoint(x: 0, y: 41)
        XCTAssertEqual(
            DesignBoardZoom.opening(tile: tile, origin: origin, in: size, progress: 0),
            CGRect(x: 100, y: 121, width: 200, height: 150), "starts as the tile, below the board's header"
        )
        XCTAssertEqual(
            DesignBoardZoom.opening(tile: tile, origin: origin, in: size, progress: 1), CGRect(origin: .zero, size: size)
        )
        XCTAssertEqual(
            DesignBoardZoom.opening(tile: tile, origin: origin, in: size, progress: 0.5),
            CGRect(x: 50, y: 60.5, width: 500, height: 375)
        )
        XCTAssertEqual(DesignBoardZoom.duration(reduceMotion: true), MokunMotion.standardDuration)
    }

    func testTheOpeningWaitsForThePageToPaintAndAPageNeverShownHasNothingToFallBackWith() {
        XCTAssertEqual(DesignBoardZoom.pose(stage: .out, painted: true), .hidden)
        XCTAssertEqual(DesignBoardZoom.pose(stage: .entering, painted: false), .waiting)
        XCTAssertEqual(DesignBoardZoom.pose(stage: .entering, painted: true), .grow)
        XCTAssertEqual(DesignBoardZoom.pose(stage: .zoomed, painted: false), .shown)
        XCTAssertEqual(DesignBoardZoom.pose(stage: .leaving, painted: true), .fall)
        XCTAssertEqual(DesignBoardZoom.pose(stage: .leaving, painted: false), .hidden)
    }

    func testTheZoomWaitsForTheDocumentOfThePageItIsIntoNotTheOneBefore() {
        let client = DesignClientFake()
        let home = page("artifacts/a/home.html")
        let phone = page("artifacts/a/phone.html")
        let store = openStore(client: client, pages: [home, phone])
        func target(_ ref: String) -> DesignPreviewTarget {
            DesignPreviewTarget(sessionId: "s1", ref: ref, version: nil, modifiedAt: 1, runtimeInstance: nil)
        }
        store.preview.show(target(home.ref))
        store.preview.didFinishLoad()
        XCTAssertTrue(store.zoomedPageIsUp, "the page on screen is the selected one and has painted")

        store.isBoardOpen = true
        store.focusPage(page: phone.id, device: nil, rect: tile)
        XCTAssertFalse(store.zoomedPageIsUp, "the preview still shows the page before")
        store.preview.show(target(phone.ref))
        XCTAssertFalse(store.zoomedPageIsUp, "its document has not painted yet")
        store.preview.didFinishLoad()
        XCTAssertTrue(store.zoomedPageIsUp)
    }

    func testThePathIsOfferedOverAZoomedPageAndOnAPlainPreviewWithSeveralPages() {
        let client = DesignClientFake()
        let home = page("artifacts/a/home.html")
        let one = openStore(client: client, pages: [home])
        XCTAssertFalse(one.offersBoardPath, "one page has no board worth going to")
        let store = openStore(client: client, pages: [home, page("artifacts/a/b.html")])
        XCTAssertTrue(store.offersBoardPath)
        store.isBoardOpen = true
        XCTAssertFalse(store.offersBoardPath, "the board has its own header")
        store.focusPage(page: home.id, device: nil, rect: tile)
        XCTAssertTrue(store.offersBoardPath)
    }

    func testDecodesTheBoardsTilesAndArrows() throws {
        let info = try XCTUnwrap(DesignBoardInfo.decode([
            "success": true, "path": "b",
            "flows": ["tiles": ["s1/a/home.html", "s1/a/cart.html"],
                      "arrows": [["from": "s1/a/home.html", "to": "s1/a/cart.html"], ["from": "x"]]]
        ]))
        XCTAssertEqual(info.flows.tiles, ["s1/a/home.html", "s1/a/cart.html"])
        XCTAssertEqual(info.flows.arrows, [.init(from: "s1/a/home.html", to: "s1/a/cart.html")])
        XCTAssertEqual(try XCTUnwrap(DesignBoardInfo.decode(["success": true, "path": "b"])).flows, DesignBoardFlows())
    }

    func testAFlowStartsAtThePageAndFollowsItsArrows() {
        let flows = DesignBoardFlows(
            tiles: ["home", "about", "cart", "pay", "faq"],
            arrows: [.init(from: "home", to: "cart"), .init(from: "cart", to: "pay"),
                     .init(from: "pay", to: "home"), .init(from: "about", to: "faq")]
        )
        let pages = ["faq", "about", "home", "cart", "pay", "hidden"]
        XCTAssertEqual(DesignFlowOrder.sequence(flows: flows, start: "home", pages: pages).prefix(3), ["home", "cart", "pay"])
        XCTAssertEqual(
            DesignFlowOrder.sequence(flows: flows, start: "cart", pages: pages),
            ["cart", "pay", "home", "about", "faq", "hidden"], "the next tile in reading order goes on where the arrows end"
        )
        XCTAssertEqual(
            DesignFlowOrder.sequence(flows: DesignBoardFlows(), start: "cart", pages: pages),
            ["cart", "faq", "about", "home", "pay", "hidden"], "without arrows: the design's own order"
        )
        XCTAssertEqual(DesignFlowOrder.sequence(flows: flows, start: "gone", pages: ["home", "cart"]), ["home", "cart"])
    }

    func testPresentAllVariantsFollowsTheBoardOnceItIsRead() async {
        let client = DesignClientFake()
        let a = page("artifacts/a/a.html"), b = page("artifacts/a/b.html"), c = page("artifacts/a/c.html")
        let store = openStore(client: client, pages: [a, b, c])
        let unit = store.units[0]
        XCTAssertEqual(store.presentationOrder(of: unit).map(\.id), [a.id, b.id, c.id], "no board read: the listing")
        client.boardAnswer = DesignBoardInfo(
            path: "b", revision: "1", created: false, added: [], missing: [], omitted: 0,
            flows: DesignBoardFlows(tiles: [a.id, b.id, c.id], arrows: [.init(from: a.id, to: c.id), .init(from: c.id, to: b.id)])
        )
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        XCTAssertEqual(store.presentationOrder(of: unit).map(\.id), [a.id, c.id, b.id])
        store.selectedPageId = b.id
        XCTAssertEqual(store.presentationOrder(of: unit).map(\.id), [b.id, a.id, c.id])
    }

    func testAnotherDesignLeavesNothingOfThisBoard() async {
        let client = DesignClientFake()
        let store = openStore(client: client, pages: [page("artifacts/a/a.html")])
        await store.board.reconcile(sessionId: "s1", title: "Shop")
        store.open("p2")
        XCTAssertEqual(store.board.phase, .idle)
        XCTAssertTrue(store.board.modifiedAt.isEmpty)
    }
}
