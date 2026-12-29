import XCTest
@testable import Mokun

/// The slide strip of a deck page in the Design preview: the selector on the
/// wire, the order math of a drop or a Move up / down, the `reorder` direct
/// edit built from two slides, and when the strip reads the slides again.
@MainActor
final class DeckSlideStripTests: XCTestCase {
    private func slides(_ titles: [String], selectors: Bool = true) -> [DeckSlideNotes] {
        titles.enumerated().map { offset, title in
            DeckSlideNotes(
                index: offset, title: title, notes: "",
                selector: selectors ? "section.slide:nth-of-type(\(offset + 1))" : ""
            )
        }
    }

    func testTheSelectorDecodesAndDefaultsToEmpty() throws {
        let wire = try JSONSerialization.jsonObject(with: Data(##"""
        {"success": true, "slides": [
          {"index": 0, "title": "Hello", "notes": "", "id": "intro", "selector": "[data-slide-id=\"intro\"]"},
          {"index": 1, "title": "Why", "notes": "", "selector": ""},
          {"index": 2, "title": "Old runtime", "notes": ""}]}
        """##.utf8))
        let decoded = DeckSlideNotes.decodeList(wire)
        XCTAssertEqual(decoded.map(\.selector), ["[data-slide-id=\"intro\"]", "", ""])
        XCTAssertEqual(DeckSlideNotes(index: 0, title: "t", notes: "n").selector, "")
    }

    func testADropLandsAfterALowerTargetAndBeforeAHigherOne() throws {
        let deck = slides(["A", "B", "C", "D"])
        let down = try XCTUnwrap(DeckSlideOrder.drop(deck[0], onto: deck[2]))
        XCTAssertEqual(down.position, .after)
        XCTAssertEqual(down.relativeTo.index, 2)
        let up = try XCTUnwrap(DeckSlideOrder.drop(deck[3], onto: deck[1]))
        XCTAssertEqual(up.position, .before)
        XCTAssertNil(DeckSlideOrder.drop(deck[1], onto: deck[1]), "dropping a slide on itself changes nothing")
    }

    func testSlidesWithoutASelectorDoNotMove() {
        let deck = slides(["A", "B", "C"], selectors: false)
        XCTAssertNil(DeckSlideOrder.drop(deck[0], onto: deck[1]))
        XCTAssertNil(DeckSlideOrder.step(deck[1], by: 1, in: deck))
        var mixed = slides(["A", "B"])
        mixed[1] = DeckSlideNotes(index: 1, title: "B", notes: "")
        XCTAssertNil(DeckSlideOrder.drop(mixed[0], onto: mixed[1]), "a target without a selector cannot be named")
        XCTAssertNil(DeckSlideOrder.slide(carrying: "", in: mixed))
    }

    func testMoveUpAndDownStepOverTheNeighbour() throws {
        let deck = slides(["A", "B", "C"])
        let up = try XCTUnwrap(DeckSlideOrder.step(deck[1], by: -1, in: deck))
        XCTAssertEqual([up.relativeTo.index, up.moving.index], [0, 1])
        XCTAssertEqual(up.position, .before)
        let down = try XCTUnwrap(DeckSlideOrder.step(deck[1], by: 1, in: deck))
        XCTAssertEqual(down.relativeTo.index, 2)
        XCTAssertEqual(down.position, .after)
        XCTAssertNil(DeckSlideOrder.step(deck[0], by: -1, in: deck), "the first slide cannot move up")
        XCTAssertNil(DeckSlideOrder.step(deck[2], by: 1, in: deck), "the last slide cannot move down")
    }

    func testTheReorderEditNamesBothSlides() throws {
        let deck = slides(["A", "B", "C"])
        let move = try XCTUnwrap(DeckSlideOrder.drop(deck[2], onto: deck[0]))
        let edit = DeckSlideOrder.edit(for: move)
        XCTAssertEqual(edit.edit["kind"] as? String, "reorder")
        XCTAssertEqual(edit.edit["selector"] as? String, deck[2].selector)
        XCTAssertEqual(edit.edit["relativeTo"] as? String, deck[0].selector)
        XCTAssertEqual(edit.edit["position"] as? String, "before")
        XCTAssertEqual(DeckSlideOrder.slide(carrying: deck[1].selector, in: deck)?.index, 1)
    }

    func testDraggingASelectedSlideMovesTheWholeSelectionAsOneBlockInDeckOrder() throws {
        let deck = slides(["A", "B", "C", "D", "E"])
        let move = try XCTUnwrap(DeckSlideOrder.dropMove(
            carrying: deck[3].selector, selection: [3, 1], onto: deck[4], in: deck))
        XCTAssertEqual([move.moving.index] + move.with.map(\.index), [1, 3], "the block keeps its order")
        XCTAssertEqual(move.relativeTo.index, 4)
        XCTAssertEqual(move.position, .after)
        let edit = DeckSlideOrder.edit(for: move).edit
        XCTAssertEqual(edit["selector"] as? String, deck[1].selector)
        XCTAssertEqual(edit["with"] as? [String], [deck[3].selector])
        XCTAssertEqual(DeckSlideOrder.index(of: 1, after: move, count: 5), 3, "A, C, E, B, D")
        XCTAssertEqual(DeckSlideOrder.index(of: 0, after: move, count: 5), 0)
        XCTAssertEqual(DeckSlideOrder.index(of: 4, after: move, count: 5), 2)

        let before = try XCTUnwrap(DeckSlideOrder.dropMove(carrying: deck[1].selector, selection: [1, 3], onto: deck[0], in: deck))
        XCTAssertEqual(before.position, .before)
    }

    func testADropOntoTheSelectionOrOfAnUnselectedSlideIsAPlainMove() throws {
        let deck = slides(["A", "B", "C", "D"])
        XCTAssertNil(DeckSlideOrder.dropMove(carrying: deck[1].selector, selection: [1, 2], onto: deck[2], in: deck))
        let alone = try XCTUnwrap(DeckSlideOrder.dropMove(carrying: deck[0].selector, selection: [1, 2], onto: deck[3], in: deck))
        XCTAssertTrue(alone.with.isEmpty, "the carried slide is not selected: only it moves")
        XCTAssertEqual(alone.moving.index, 0)
    }

    func testCommandAndShiftGatherSlidesAndAPlainClickClearsThem() {
        let deck = slides(["A", "B", "C", "D", "E"])
        let strip = DesignDeckStrip()
        strip.extendSelection(to: deck[1], shift: false)
        strip.extendSelection(to: deck[3], shift: false)
        XCTAssertEqual(strip.selection, [1, 3])
        strip.extendSelection(to: deck[1], shift: false)
        XCTAssertEqual(strip.selection, [3], "Command toggles")
        strip.extendSelection(to: deck[0], shift: true)
        XCTAssertEqual(strip.selection, [0, 1, 2, 3], "Shift extends from the nearest selected slide")
        strip.clearSelection()
        XCTAssertTrue(strip.selection.isEmpty)
    }

    func testTheStripReadsSlidesAgainOnlyWhenThePageWasWritten() async {
        let client = DesignClientFake()
        client.deckSlides = slides(["A", "B"])
        let strip = DesignDeckStrip()
        let page = DesignActionTarget(sessionId: "s1", ref: "artifacts/deck/index.html")

        strip.refresh(of: page, modifiedAt: 5, client: client)
        for _ in 0..<50 where strip.slides.count != 2 { await Task.yield() }
        XCTAssertEqual(strip.slides.map(\.title), ["A", "B"])

        client.deckSlides = slides(["B", "A", "C"])
        strip.refresh(of: page, modifiedAt: 5, client: client)
        for _ in 0..<10 { await Task.yield() }
        XCTAssertEqual(strip.slides.count, 2, "the same write is not read again")

        strip.refresh(of: page, modifiedAt: 6, client: client)
        for _ in 0..<50 where strip.slides.count != 3 { await Task.yield() }
        XCTAssertEqual(strip.slides.map(\.title), ["B", "A", "C"])

        strip.refresh(of: nil, modifiedAt: 0, client: client)
        XCTAssertTrue(strip.slides.isEmpty)
    }

    func testADeckStripReorderIsOneDirectEditThatLoadsTheWrittenPage() async throws {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.edits.setPage(sessionId: "s1", ref: "artifacts/deck/index.html")
        let deck = slides(["A", "B", "C"])
        let move = try XCTUnwrap(DeckSlideOrder.step(deck[0], by: 1, in: deck))
        store.reorderSlide(move)
        for _ in 0..<100 where client.edited.isEmpty { await Task.yield() }
        let sent = try XCTUnwrap(client.edited.first)
        XCTAssertFalse(sent.preview)
        guard case .direct(let gesture) = sent.edit else { return XCTFail("a direct edit was expected") }
        XCTAssertEqual(gesture.edit["position"] as? String, "after")
        XCTAssertEqual(gesture.edit["relativeTo"] as? String, deck[1].selector)
    }

    func testASecondReorderWaitsUntilTheFirstIsWrittenAndReadBack() async throws {
        XCTAssertNil(DeckSlideOrder.pendingReason(writing: false, reading: false))
        XCTAssertNotNil(DeckSlideOrder.pendingReason(writing: true, reading: false))
        XCTAssertNotNil(DeckSlideOrder.pendingReason(writing: false, reading: true))

        let client = DesignClientFake()
        client.deckSlides = slides(["A", "B", "C"])
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.edits.setPage(sessionId: "s1", ref: "artifacts/deck/index.html")
        let deck = slides(["A", "B", "C"])
        let move = try XCTUnwrap(DeckSlideOrder.step(deck[0], by: 1, in: deck))
        store.reorderSlide(move)
        XCTAssertNotNil(store.deckReorderLock, "the write is queued: positional selectors are stale until it is read back")
        store.reorderSlide(move)
        for _ in 0..<100 where client.edited.isEmpty { await Task.yield() }
        for _ in 0..<20 { await Task.yield() }
        XCTAssertEqual(client.edited.count, 1, "the second move named slides by positions that no longer hold")
    }

    func testTheReaderStaysOnTheirSlideThroughAMove() throws {
        let deck = slides(["A", "B", "C", "D"])
        let down = try XCTUnwrap(DeckSlideOrder.drop(deck[0], onto: deck[2]))
        // A B C D -> B C A D
        XCTAssertEqual(DeckSlideOrder.index(of: 0, after: down, count: 4), 2)
        XCTAssertEqual(DeckSlideOrder.index(of: 1, after: down, count: 4), 0)
        XCTAssertEqual(DeckSlideOrder.index(of: 3, after: down, count: 4), 3)
        let up = try XCTUnwrap(DeckSlideOrder.drop(deck[3], onto: deck[1]))
        // A B C D -> A D B C
        XCTAssertEqual(DeckSlideOrder.index(of: 2, after: up, count: 4), 3)
    }

    // MARK: Delete and duplicate

    func testAnActionTakesTheSelectionElseTheSlideItIsOn() {
        let deck = slides(["A", "B", "C", "D"])
        func taken(at slide: DeckSlideNotes?, _ selection: Set<Int>, current: Int?) -> [Int] {
            DeckSlideChange.targets(at: slide, selection: selection, current: current, in: deck).map(\.index)
        }
        XCTAssertEqual(taken(at: nil, [], current: 2), [2])
        XCTAssertEqual(taken(at: nil, [3, 1], current: 2), [1, 3])
        XCTAssertEqual(taken(at: deck[3], [3, 1], current: 2), [1, 3])
        XCTAssertEqual(taken(at: deck[0], [3, 1], current: 2), [0], "a row outside the selection is on its own")
        XCTAssertEqual(taken(at: nil, [], current: nil), [])
    }

    func testTheSlideToShowAfterAChange() {
        let deck = slides(["A", "B", "C", "D"])
        XCTAssertEqual(DeckSlideChange.delete.slideToShow(taking: [deck[1]], reading: 1, count: 4), 1, "the next slide")
        XCTAssertEqual(DeckSlideChange.delete.slideToShow(taking: [deck[0]], reading: 2, count: 4), 1, "the same slide")
        XCTAssertEqual(DeckSlideChange.delete.slideToShow(taking: [deck[3]], reading: 3, count: 4), 2, "the last one left")
        XCTAssertEqual(DeckSlideChange.duplicate.slideToShow(taking: [deck[0], deck[2]], reading: 0, count: 4), 3)
    }

    private func store(showing titles: [String]) async -> (DesignTabStore, DesignClientFake) {
        let client = DesignClientFake()
        client.deckSlides = slides(titles)
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.edits.setPage(sessionId: "s1", ref: "artifacts/deck/index.html")
        return (store, client)
    }

    func testADeleteIsOneEditThatNamesTheSlide() async throws {
        let deck = slides(["A", "B", "C"])
        let (store, client) = await store(showing: ["A", "B", "C"])
        let change = DeckSlideChange.delete.edit(for: [deck[1]])
        XCTAssertEqual(change.edit["kind"] as? String, "slides")
        XCTAssertEqual(change.edit["action"] as? String, "delete")
        XCTAssertEqual(change.edit["selectors"] as? [String], [deck[1].selector])

        store.direct.apply(change)
        for _ in 0..<100 where client.edited.isEmpty { await Task.yield() }
        guard case .direct(let sent) = try XCTUnwrap(client.edited.first).edit else {
            return XCTFail("a direct edit was expected")
        }
        XCTAssertEqual(sent, change)
    }

    func testTheLastSlideStays() {
        XCTAssertNil(DeckSlideChange.keepsOneReason(removing: 1, of: 2))
        XCTAssertNotNil(DeckSlideChange.keepsOneReason(removing: 1, of: 1))
        XCTAssertNotNil(DeckSlideChange.keepsOneReason(removing: 3, of: 3))
    }

    // MARK: A click while the page loads

    func testAClickWhileThePageLoadsAgainIsTheSlideTheLoadComesBackTo() {
        final class Transport: DesignPreviewTransport {
            var sent: [[String: Any]] = []
            func deliver(_ message: [String: Any]) { sent.append(message) }
        }
        let host = DesignPreviewHost()
        let transport = Transport()
        host.transport = transport
        host.show(DesignPreviewTarget(
            sessionId: "s1", ref: "artifacts/deck/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Deck", scroll: .zero, viewport: .zero))
        host.receive(.deck(index: 2, total: 3))
        host.reload()
        host.goDeck(.goto(0))
        transport.sent.removeAll()
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Deck", scroll: .zero, viewport: .zero))
        let gotos = transport.sent.filter { $0["type"] as? String == "deckGo" }.compactMap { $0["index"] as? Int }
        XCTAssertEqual(gotos, [0])
    }

    // MARK: Pictures

    /// A 1 x 1 JPEG, base64.
    private static let jpeg = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: 1, pixelsHigh: 1, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!.representation(using: .jpeg, properties: [:])!.base64EncodedString()

    func testARowKeepsItsPictureWhileTheNewOneIsDrawn() async {
        let client = DesignClientFake()
        client.deckPictures["h0"] = Self.jpeg
        let loader = DeckThumbnailLoader()
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "d.html"), client: client)
        let old = DeckSlideNotes(index: 0, title: "S", notes: "", hash: "h0")
        loader.want(old, writtenAt: 1)
        await waitUntil { loader.images.count == 1 }

        let restyled = DeckSlideNotes(index: 0, title: "S", notes: "", hash: "h0b")
        loader.retain([restyled], writtenAt: 2)
        XCTAssertNotNil(loader.image(for: restyled, writtenAt: 2))
    }

    private func hashed(_ count: Int) -> [DeckSlideNotes] {
        (0..<count).map { DeckSlideNotes(index: $0, title: "S\($0)", notes: "", hash: "h\($0)") }
    }

    func testPicturesAreKeptByHashSoAReorderAsksForNothing() async {
        let client = DesignClientFake()
        let deck = hashed(3)
        client.deckPictures = ["h0": Self.jpeg, "h1": Self.jpeg, "h2": Self.jpeg]
        let loader = DeckThumbnailLoader()
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "d.html"), client: client)
        deck.forEach { loader.want($0, writtenAt: 1) }
        await waitUntil { loader.images.count == 3 }
        XCTAssertEqual(loader.images.count, 3)
        XCTAssertEqual(client.deckPictureAsks.count, 3)

        // The deck was reordered and one slide edited: only the new hash is asked for.
        let reordered = [deck[2], deck[0], DeckSlideNotes(index: 2, title: "S1", notes: "", hash: "h1b")]
        client.deckPictures["h1b"] = Self.jpeg
        reordered.enumerated().forEach { offset, slide in
            loader.want(DeckSlideNotes(index: offset, title: slide.title, notes: "", hash: slide.hash), writtenAt: 2)
        }
        await waitUntil { loader.images.count == 4 }
        XCTAssertEqual(client.deckPictureAsks.count, 4)
        XCTAssertEqual(client.deckPictureAsks.last?.hash, "h1b")
    }

    func testAFailedPictureReadIsAskedAgainWhenTheRowReturns() async {
        let client = DesignClientFake()
        client.deckPictures["h0"] = Self.jpeg
        client.deckPictureFails = true
        let loader = DeckThumbnailLoader()
        let slide = hashed(1)[0]
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "d.html"), client: client)
        loader.want(slide, writtenAt: 1)
        await waitUntil { client.deckPictureAsks.count == 1 }
        for _ in 0..<20 { await Task.yield() }
        XCTAssertNil(loader.image(for: slide, writtenAt: 1))

        client.deckPictureFails = false
        loader.want(slide, writtenAt: 1)
        await waitUntil { loader.images.count == 1 }
        XCTAssertEqual(client.deckPictureAsks.count, 2, "a thrown read is not the final answer")
        XCTAssertNotNil(loader.image(for: slide, writtenAt: 1))
    }

    func testAtMostThreePicturesAreReadAtOnceAndALeftRowIsGivenUp() async {
        let client = DesignClientFake()
        client.deckPictureDelay = .milliseconds(20)
        let deck = hashed(8)
        deck.forEach { client.deckPictures[$0.hash] = Self.jpeg }
        let loader = DeckThumbnailLoader()
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "d.html"), client: client)
        deck.forEach { loader.want($0, writtenAt: 1) }
        loader.release(deck[5], writtenAt: 1)
        await waitUntil { loader.images.count == 7 }
        XCTAssertEqual(loader.images.count, 7, "the row that left before its turn was not read")
        XCTAssertEqual(client.deckPicturesPeak, DeckThumbnailLoader.maxInFlight)
        XCTAssertNil(loader.image(for: deck[5], writtenAt: 1))
    }

    func testAnAnswerForAnotherPageIsIgnoredAndAMissingPictureIsNotAskedAgain() async {
        let client = DesignClientFake()
        client.deckPictureDelay = .milliseconds(30)
        client.deckPictures["h0"] = Self.jpeg
        let loader = DeckThumbnailLoader()
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "a.html"), client: client)
        loader.want(hashed(1)[0], writtenAt: 1)
        loader.use(page: DesignActionTarget(sessionId: "s1", ref: "b.html"), client: client)
        try? await Task.sleep(for: .milliseconds(80))
        XCTAssertTrue(loader.images.isEmpty, "the stale answer is dropped")

        let none = DeckSlideNotes(index: 5, title: "x", notes: "", hash: "nothing")
        loader.want(none, writtenAt: 1)
        await waitUntil { client.deckPictureAsks.count == 2 }
        try? await Task.sleep(for: .milliseconds(60))
        loader.want(none, writtenAt: 1)
        XCTAssertEqual(client.deckPictureAsks.count, 2, "a slide the runtime could not draw waits for a changed hash")
    }
}
