import XCTest
@testable import Mokun

/// The presenter view of a deck page: the slides and notes the runtime reads,
/// the keys of both windows, the timer, the screen split and the session that
/// follows the audience's slide. Tauri pins the same behavior in
/// `app/use-design-present.test.tsx`.
@MainActor
final class DeckPresenterTests: XCTestCase {
    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }

    private func session(slides: Int = 5) -> DeckPresenterSession {
        DeckPresenterSession(
            sessionId: "s1", ref: "artifacts/deck/index.html", title: "Launch",
            slides: (0..<slides).map { DeckSlideNotes(index: $0, title: "Slide \($0 + 1)", notes: "Notes \($0 + 1)") },
            modifiedAt: 7, runtimeInstance: "rt", endpoint: { nil }, now: Date(timeIntervalSince1970: 100)
        )
    }

    /// An audience that loaded and told us where it is.
    private func started(_ session: DeckPresenterSession, at index: Int, of total: Int) {
        session.audience.didCommitLoad()
        session.audience.receive(.deck(index: index, total: total))
    }

    // MARK: Wire

    func testSlidesDecodeInOrderAndTolerateGaps() throws {
        let slides = DeckSlideNotes.decodeList(try json(##"""
        {"success": true, "slides": [
          {"index": 1, "title": "Why", "notes": "Say it slowly.\nPause.", "id": "why", "hash": "h-why"},
          {"index": 0, "title": "Hello", "notes": "", "id": 7, "hash": null},
          {"title": "no index"},
          {"index": -1, "title": "negative"}]}
        """##))
        XCTAssertEqual(slides.map(\.index), [0, 1])
        XCTAssertEqual(slides[1].notes, "Say it slowly.\nPause.")
        XCTAssertEqual(slides[1].slideId, "why")
        XCTAssertEqual(slides[1].hash, "h-why")
        XCTAssertEqual(slides[0].slideId, "", "a malformed id is no id")
        XCTAssertEqual(slides[0].hash, "")
        XCTAssertTrue(DeckSlideNotes.decodeList(try json(#"{"success": true, "slides": []}"#)).isEmpty, "a page without a deck stage has no slides")
        XCTAssertTrue(DeckSlideNotes.decodeList(nil).isEmpty)
    }

    func testTheDeckMessageIsTolerant() {
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "deck", "index": 2, "total": 12]), .deck(index: 2, total: 12))
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "deck", "index": 40, "total": 12]), .deck(index: 11, total: 12), "clamped to the deck")
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "deck", "index": 0, "total": 0]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "deck", "index": -1, "total": 3]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "deck", "index": "x", "total": 3]))
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "deck", "index": 1e300, "total": 12]), .deck(index: 11, total: 12), "an absurd index clamps instead of trapping")
        XCTAssertTrue(DeckSlideNotes.decodeList(["slides": [["index": 1e300]]]).isEmpty, "an out-of-range slide index drops out")
    }

    // MARK: Keys

    private func action(_ key: UInt16, shift: Bool = false, other: Bool = false, last: Int? = 11) -> DeckPresenterAction? {
        DeckPresenterKey.action(keyCode: key, shift: shift, hasOtherModifiers: other, lastSlide: last)
    }

    func testArrowsSpaceAndPagingDriveTheDeck() {
        for key: UInt16 in [124, 125, 121, 49] { XCTAssertEqual(action(key), .go(.next), "key \(key)") }
        for key: UInt16 in [123, 126, 116] { XCTAssertEqual(action(key), .go(.prev), "key \(key)") }
        XCTAssertEqual(action(49, shift: true), .go(.prev), "shift-space goes back")
        XCTAssertEqual(action(115), .go(.goto(0)))
        XCTAssertEqual(action(119), .go(.goto(11)))
        XCTAssertNil(action(119, last: nil), "no deck, no last slide")
    }

    func testEscapeEndsAndTheOtherKeysAreLeftAlone() {
        XCTAssertEqual(action(53), .end)
        XCTAssertEqual(action(35), .toggleOverlay)
        XCTAssertEqual(action(15), .resetTimer)
        XCTAssertNil(action(124, shift: true), "shift-arrow is the page's own")
        XCTAssertNil(action(124, other: true), "command-arrow is the system's")
        XCTAssertNil(action(0), "a letter the presentation does not use")
    }

    // MARK: Timer and screens

    func testTheTimerReadsAsMinutesThenHours() {
        XCTAssertEqual(DeckPresenterClock.formatted(0), "0:00")
        XCTAssertEqual(DeckPresenterClock.formatted(65.9), "1:05")
        XCTAssertEqual(DeckPresenterClock.formatted(3725), "1:02:05")
        XCTAssertEqual(DeckPresenterClock.formatted(-4), "0:00")
        var clock = DeckPresenterClock(startedAt: Date(timeIntervalSince1970: 100))
        XCTAssertEqual(clock.elapsed(at: Date(timeIntervalSince1970: 160)), 60)
        clock.reset(at: Date(timeIntervalSince1970: 160))
        XCTAssertEqual(clock.elapsed(at: Date(timeIntervalSince1970: 170)), 10)
        XCTAssertEqual(clock.elapsed(at: Date(timeIntervalSince1970: 100)), 0, "never negative")
    }

    func testTwoScreensSplitAudienceAndPresenter() {
        let frames = [CGRect(x: 0, y: 0, width: 1512, height: 982), CGRect(x: 1512, y: 0, width: 1920, height: 1080)]
        XCTAssertTrue(DeckPresenterLayout.plan(screens: frames, current: 0) == (1, 0), "the audience takes the other screen")
        XCTAssertTrue(DeckPresenterLayout.plan(screens: frames, current: 1) == (0, 1))
        let one = DeckPresenterLayout.plan(screens: [frames[0]], current: 0)
        XCTAssertEqual(one.audience, 0)
        XCTAssertNil(one.presenter, "one screen: the presenter is an overlay")
        let three = DeckPresenterLayout.plan(screens: frames + [CGRect(x: 3432, y: 0, width: 800, height: 600)], current: 2)
        XCTAssertTrue(three == (0, 2))
        XCTAssertTrue(DeckPresenterLayout.plan(screens: frames, current: 9) == (1, 0), "an unknown current screen counts as the first")
    }

    // MARK: Session

    func testTheSessionFollowsTheAudiencesSlide() {
        let session = session()
        XCTAssertEqual(session.total, 5, "before the page speaks, the notes' count")
        XCTAssertEqual(session.index, 0)
        XCTAssertEqual(session.current.target?.slide, 1)
        XCTAssertEqual(session.upcoming.target?.slide, 2)

        session.audience.receive(.deck(index: 3, total: 5))
        XCTAssertEqual(session.index, 0, "a message from the page before this load committed is stale")

        started(session, at: 2, of: 5)
        XCTAssertEqual(session.index, 2)
        XCTAssertEqual(session.positionLabel, "3 / 5")
        XCTAssertEqual(session.currentSlide?.notes, "Notes 3")
        XCTAssertEqual(session.nextSlide?.title, "Slide 4")
        XCTAssertEqual(session.current.target?.slide, 3, "the current slide's view sits on the hash of slide 3")
        XCTAssertEqual(session.upcoming.target?.slide, 4, "and the next on slide 4's (hashes count from 1)")
        XCTAssertEqual(session.upcoming.loadURL?.fragment, "4")

        session.audience.receive(.deck(index: 4, total: 5))
        XCTAssertFalse(session.hasNext)
        XCTAssertNil(session.nextSlide)
        XCTAssertEqual(session.upcoming.target?.slide, 5, "the last slide has no next to show")
    }

    func testKeysBecomeDeckCommandsOnTheAudience() {
        let session = session()
        final class Transport: DesignPreviewTransport {
            var sent: [[String: Any]] = []
            func deliver(_ message: [String: Any]) { sent.append(message) }
                }
        let transport = Transport()
        session.audience.transport = transport
        session.audience.didCommitLoad()
        session.audience.receive(.ready(url: "", title: "Launch", scroll: .zero, viewport: .zero))
        transport.sent.removeAll()

        session.perform(.go(.next))
        session.perform(.go(.goto(0)))
        let commands = transport.sent.filter { $0["type"] as? String == "deckGo" }
        XCTAssertEqual(commands.count, 2)
        XCTAssertEqual(commands[0]["command"] as? String, "next")
        XCTAssertEqual(commands[1]["command"] as? String, "goto")
        XCTAssertEqual(commands[1]["index"] as? Int, 0)
    }

    func testARefreshedListKeepsTheSlideWithTheSameId() {
        final class Transport: DesignPreviewTransport {
            var sent: [[String: Any]] = []
            func deliver(_ message: [String: Any]) { sent.append(message) }
                }
        func deck(_ ids: [String]) -> [DeckSlideNotes] {
            ids.enumerated().map { DeckSlideNotes(index: $0.offset, title: $0.element, notes: "", slideId: $0.element) }
        }
        let session = DeckPresenterSession(
            sessionId: "s1", ref: "artifacts/deck/index.html", title: "Launch", slides: deck(["intro", "plan", "ask"]),
            modifiedAt: 7, runtimeInstance: "rt", endpoint: { nil }
        )
        let transport = Transport()
        session.audience.transport = transport
        started(session, at: 1, of: 3)
        session.audience.receive(.ready(url: "", title: "Launch", scroll: .zero, viewport: .zero))
        transport.sent.removeAll()
        func gotos() -> [Int] { transport.sent.filter { $0["type"] as? String == "deckGo" }.compactMap { $0["index"] as? Int } }

        // A slide inserted in front: "plan" is at index 2 now; the reloaded page still reports index 1.
        session.refresh(slides: deck(["intro", "agenda", "plan", "ask"]))
        XCTAssertEqual(gotos(), [2])
        session.audience.receive(.deck(index: 2, total: 4))
        XCTAssertEqual(session.currentSlide?.slideId, "plan")

        // The shown slide is gone: it stays on the index, no command.
        transport.sent.removeAll()
        session.refresh(slides: deck(["intro", "agenda", "ask"]))
        XCTAssertEqual(gotos(), [])

        // No ids at all: by index.
        session.refresh(slides: (0..<3).map { DeckSlideNotes(index: $0, title: "S", notes: "") })
        XCTAssertEqual(gotos(), [])
    }

    func testARewrittenPageReloadsThePresenterAndReadsTheSlidesAgain() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let session = session(slides: 3)
        store.presenter = session
        func list(modifiedAt: Double) -> [DesignPreviewUnit] {
            [DesignPreviewUnit(
                sessionId: "s1", unit: "artifacts/deck", modifiedAt: modifiedAt,
                pages: [DesignPreviewPage(
                    sessionId: "s1", ref: "artifacts/deck/index.html", absolutePath: "/p/index.html", title: nil, modifiedAt: modifiedAt
                )]
            )]
        }

        store.units = list(modifiedAt: 7)
        store.followPresenter()
        XCTAssertEqual(session.modifiedAt, 7, "the page was not written again: nothing reloads")

        client.deckSlides = (0..<4).map { DeckSlideNotes(index: $0, title: "New \($0)", notes: "") }
        store.units = list(modifiedAt: 9)
        store.followPresenter()
        XCTAssertEqual(session.modifiedAt, 9)
        XCTAssertEqual(session.audience.target?.modifiedAt, 9, "the audience loads the new write")
        XCTAssertEqual(session.current.target?.modifiedAt, 9)
        for _ in 0..<50 where session.slides.count != 4 { await Task.yield() }
        XCTAssertEqual(session.slides.map(\.title), ["New 0", "New 1", "New 2", "New 3"])

        session.end()
        store.units = list(modifiedAt: 11)
        store.followPresenter()
        XCTAssertEqual(session.modifiedAt, 9, "an ended presentation is left alone")
    }

    func testTheOverlayExistsOnlyWithoutASecondScreen() {
        let session = session()
        XCTAssertFalse(session.showsOverlay)
        session.perform(.toggleOverlay)
        XCTAssertTrue(session.showsOverlay)
        session.perform(.toggleOverlay)
        XCTAssertFalse(session.showsOverlay)
        session.hasPresenterWindow = true
        session.perform(.toggleOverlay)
        XCTAssertFalse(session.showsOverlay, "the presenter window is already there")
    }

    func testResetStartsTheTimerOver() {
        let session = session()
        XCTAssertEqual(session.clock.elapsed(at: Date(timeIntervalSince1970: 130)), 30)
        session.perform(.resetTimer)
        XCTAssertLessThan(session.clock.elapsed(at: Date()), 2)
    }

    func testEndingTellsTheWindowsOnce() {
        let session = session()
        var ended = 0
        session.onEnd = { ended += 1 }
        session.perform(.end)
        session.end()
        XCTAssertEqual(ended, 1)
    }

    func testAnOrdinaryPagePresentsAlone() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let page = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 1)
        let plain = await store.presentation(of: page)
        XCTAssertEqual(plain, .page)
        client.deckSlides = [DeckSlideNotes(index: 0, title: "Hello", notes: "")]
        let deck = await store.presentation(of: page)
        XCTAssertEqual(deck, .deck(client.deckSlides))
    }
}
