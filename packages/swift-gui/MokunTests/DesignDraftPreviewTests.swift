import MokunGUIKit
import XCTest
@testable import Mokun

/// The draft of a page the model is still writing: how the live rail carries
/// it, when the preview shows it, how often it reloads, and the route it
/// loads through. Tauri pins the same rules in `domain/design-draft.test.ts`.
@MainActor
final class DesignDraftPreviewTests: XCTestCase {
    private func step(_ id: String, phase: PresentationPhase, draft: DesignDraftStep?) -> TurnStepSnapshot {
        TurnStepSnapshot(
            id: id, kind: .tool, phase: phase, title: "Writing", summary: "", subtitle: nil, icon: .write,
            reasoning: nil, toolCallId: id, toolName: "create_artifact", argsPreview: nil,
            startedAt: 1, designDraft: draft
        )
    }

    private func target(rev: Int?, ref: String = "artifacts/a/a.html", modifiedAt: Double = 5) -> DesignPreviewTarget {
        DesignPreviewTarget(
            sessionId: "s1", ref: ref, version: nil, modifiedAt: modifiedAt, runtimeInstance: "rt", draftRevision: rev
        )
    }

    // MARK: Wire

    func testAStepCarriesItsDraftThroughTheWire() throws {
        let draft = DesignDraftStep(ref: "artifacts/a/a.html", revision: 3, startedAt: 1_000)
        let encoded = try JSONEncoder().encode(step("t1", phase: .running, draft: draft))
        let decoded = try JSONDecoder().decode(TurnStepSnapshot.self, from: encoded)
        XCTAssertEqual(decoded.designDraft, draft)

        let plain = try JSONEncoder().encode(step("t2", phase: .running, draft: nil))
        XCTAssertNil(try JSONDecoder().decode(TurnStepSnapshot.self, from: plain).designDraft, "an older runtime sends none")
    }

    func testTheCanvasShowsOnlyTheDraftOfItsOwnPage() {
        let own = DesignDraftStep(ref: "artifacts/a/a.html", revision: 2)
        let other = DesignDraftStep(ref: "artifacts/b/b.html", revision: 1)
        let steps = [step("t1", phase: .running, draft: own)]
        XCTAssertEqual(DesignDraftPreview.shown(in: steps, page: ("s1", "artifacts/a/a.html")), own)
        XCTAssertNil(DesignDraftPreview.shown(in: steps, page: ("s1", "artifacts/b/b.html")), "the Canvas never follows a newer page")
        XCTAssertEqual(DesignDraftPreview.shown(in: [step("t2", phase: .running, draft: other)], page: ("s1", "artifacts/b/b.html")), other)
        XCTAssertNil(DesignDraftPreview.shown(in: [step("t3", phase: .completed, draft: own)], page: ("s1", "artifacts/a/a.html")), "a finished write has no draft")
        let hidden = DesignDraftStep(ref: "artifacts/a/a.html", revision: 3, visible: false)
        XCTAssertNil(DesignDraftPreview.shown(in: [step("t4", phase: .running, draft: hidden)], page: ("s1", "artifacts/a/a.html")), "a draft that renders nothing yet stays the file")
        XCTAssertNil(DesignDraftPreview.shown(in: nil, page: ("s1", "artifacts/a/a.html")))
    }

    func testAMalformedDraftNeverBreaksTheStepItRidesOn() throws {
        var json = try XCTUnwrap(
            JSONSerialization.jsonObject(with: JSONEncoder().encode(step("t1", phase: .running, draft: nil))) as? [String: Any]
        )
        json["designDraft"] = ["ref": 7, "revision": "later"]
        let decoded = try JSONDecoder().decode(TurnStepSnapshot.self, from: JSONSerialization.data(withJSONObject: json))
        XCTAssertEqual(decoded.id, "t1")
        XCTAssertEqual(decoded.designDraft?.isUsable, false)
        XCTAssertNil(DesignDraftPreview.current(in: [decoded]))
    }

    func testADraftWithoutVisibilityOrSizeIsTakenAsVisibleAndUnsized() throws {
        let older = try JSONDecoder().decode(
            DesignDraftStep.self, from: Data(#"{"ref":"artifacts/a/a.html","revision":2,"startedAt":5}"#.utf8)
        )
        XCTAssertTrue(older.visible, "an older runtime only publishes drafts that render")
        XCTAssertEqual(older.chars, 0)
        let newer = try JSONDecoder().decode(
            DesignDraftStep.self,
            from: Data(#"{"ref":"artifacts/a/a.html","revision":0,"startedAt":5,"visible":false,"chars":4096}"#.utf8)
        )
        XCTAssertFalse(newer.visible)
        XCTAssertEqual(newer.chars, 4096)
        XCTAssertTrue(newer.isUsable, "an invisible draft is still a draft")
        let mistyped = try JSONDecoder().decode(
            DesignDraftStep.self,
            from: Data(#"{"ref":"artifacts/a/a.html","revision":1,"visible":"no","chars":-3}"#.utf8)
        )
        XCTAssertTrue(mistyped.visible)
        XCTAssertEqual(mistyped.chars, 0)
    }

    func testOnlyAVisibleDraftDrivesThePagePreview() {
        let hidden = DesignDraftStep(ref: "artifacts/car/car.html", revision: 0, visible: false, chars: 900)
        let shown = DesignDraftStep(ref: "artifacts/car/car.html", revision: 3, visible: true, chars: 1_200)
        XCTAssertNil(DesignDraftPreview.current(in: [step("t1", phase: .running, draft: hidden)]))
        XCTAssertEqual(DesignDraftPreview.newest(in: [step("t1", phase: .running, draft: hidden)]), hidden)
        XCTAssertEqual(DesignDraftPreview.pending(in: [step("t1", phase: .running, draft: hidden)]), hidden)
        XCTAssertEqual(DesignDraftPreview.current(in: [step("t1", phase: .running, draft: shown)]), shown)
        XCTAssertNil(DesignDraftPreview.pending(in: [step("t1", phase: .running, draft: shown)]), "it renders: no source stands in")
        XCTAssertNil(
            DesignDraftPreview.pending(in: [
                step("t1", phase: .running, draft: shown), step("t2", phase: .running, draft: hidden)
            ]),
            "a draft that renders keeps the page preview"
        )
        XCTAssertNil(DesignDraftPreview.pending(in: [step("t1", phase: .completed, draft: hidden)]))
        XCTAssertNil(DesignDraftPreview.pending(in: nil))
    }

    func testTheNewestRunningDraftWins() {
        let early = DesignDraftStep(ref: "artifacts/a/a.html", revision: 1)
        let late = DesignDraftStep(ref: "artifacts/b/b.html", revision: 2)
        let steps = [
            step("t1", phase: .running, draft: early),
            step("t2", phase: .running, draft: late),
            step("t3", phase: .completed, draft: DesignDraftStep(ref: "artifacts/c/c.html", revision: 9))
        ]
        XCTAssertEqual(DesignDraftPreview.current(in: steps), late, "a settled step is not drafting")
        XCTAssertNil(DesignDraftPreview.current(in: [step("t1", phase: .completed, draft: early)]))
        XCTAssertNil(DesignDraftPreview.current(in: nil))
    }

    // MARK: When the preview shows it

    func testTheShownPageShowsItsOwnDraftWhatevertheFollowing() {
        let draft = DesignDraftStep(ref: "artifacts/a/a.html", revision: 2)
        let shown = DesignDraftPreview.shown(
            draft, selected: (sessionId: "s1", ref: "artifacts/a/a.html"), displayedChat: "s1", followNewest: false, viewingEarlier: false
        )
        XCTAssertEqual(shown, draft)
    }

    func testAnotherPageIsShownOnlyWhileFollowingTheNewest() {
        let draft = DesignDraftStep(ref: "artifacts/new/new.html", revision: 1)
        func shown(follow: Bool, selected: (sessionId: String, ref: String)?) -> DesignDraftStep? {
            DesignDraftPreview.shown(draft, selected: selected, displayedChat: "s1", followNewest: follow, viewingEarlier: false)
        }
        XCTAssertEqual(shown(follow: true, selected: (sessionId: "s1", ref: "artifacts/a/a.html")), draft, "a new page has no listing yet")
        XCTAssertEqual(shown(follow: true, selected: nil), draft, "the first page of a design")
        XCTAssertNil(shown(follow: false, selected: (sessionId: "s1", ref: "artifacts/a/a.html")), "the user picked another page")
        XCTAssertNil(shown(follow: true, selected: (sessionId: "other", ref: "artifacts/a/a.html")), "another chat's page")
    }

    func testAnEarlierVersionStaysWhatItIs() {
        let draft = DesignDraftStep(ref: "artifacts/a/a.html", revision: 2)
        XCTAssertNil(DesignDraftPreview.shown(
            draft, selected: (sessionId: "s1", ref: "artifacts/a/a.html"), displayedChat: "s1", followNewest: true, viewingEarlier: true
        ))
        XCTAssertNil(DesignDraftPreview.shown(
            draft, selected: nil, displayedChat: nil, followNewest: true, viewingEarlier: false
        ), "no chat shows no draft")
        XCTAssertNil(DesignDraftPreview.shown(
            nil, selected: nil, displayedChat: "s1", followNewest: true, viewingEarlier: false
        ))
    }

    // MARK: Reload pace

    func testANewerRevisionWaitsForTheMinimumInterval() {
        let now = Date(timeIntervalSince1970: 1_000)
        let wait = DesignDraftPreview.deferral(from: target(rev: 1), to: target(rev: 2), lastLoad: now.addingTimeInterval(-0.2), now: now)
        XCTAssertEqual(try XCTUnwrap(wait), 0.5, accuracy: 0.0001)
        XCTAssertNil(
            DesignDraftPreview.deferral(from: target(rev: 1), to: target(rev: 2), lastLoad: now.addingTimeInterval(-0.8), now: now),
            "loaded long enough ago"
        )
        XCTAssertNil(DesignDraftPreview.deferral(from: target(rev: nil), to: target(rev: 1), lastLoad: now, now: now), "the first draft shows at once")
        XCTAssertNil(DesignDraftPreview.deferral(from: target(rev: 1), to: target(rev: nil), lastLoad: now, now: now), "the file replaces the draft at once")
        XCTAssertNil(
            DesignDraftPreview.deferral(from: target(rev: 1), to: target(rev: 1, ref: "artifacts/b/b.html"), lastLoad: now, now: now),
            "another page is no newer revision"
        )
    }

    func testTheHostLoadsTheDraftThenOnlyTheNewestRevisionAfterTheInterval() async throws {
        let host = DesignPreviewHost()
        var clock = Date(timeIntervalSince1970: 1_000)
        host.now = { clock }
        host.show(target(rev: 1))
        XCTAssertEqual(host.loadURL?.absoluteString, "mokun-design://preview/s1/artifacts/a/a.html?view=design&draft=1&rev=1")
        let loads = host.loadRevision

        clock = Date(timeIntervalSince1970: 1_000.69)
        host.show(target(rev: 2))
        host.show(target(rev: 3))
        XCTAssertEqual(host.loadRevision, loads, "a revision inside the interval does not reload")
        await waitUntil("host.loadRevision != loads") { host.loadRevision != loads }
        XCTAssertEqual(host.loadRevision, loads + 1, "one reload carries the newest revision")
        XCTAssertEqual(host.loadURL?.query, "view=design&draft=1&rev=3")

        host.show(target(rev: nil, modifiedAt: 9))
        XCTAssertEqual(host.loadRevision, loads + 2, "the written file replaces the draft at once")
        XCTAssertEqual(host.loadURL?.query, "view=design")
    }

    func testADraftOfANewPageOpensItAndKeepsTheReadersPlaceOnTheSamePage() {
        let host = DesignPreviewHost()
        host.show(target(rev: nil))
        host.show(target(rev: 1, ref: "artifacts/new/new.html", modifiedAt: 0))
        XCTAssertEqual(host.shownRef, "artifacts/new/new.html")
        XCTAssertEqual(host.loadURL?.path, "/s1/artifacts/new/new.html")
    }

    // MARK: Route

    func testTheRouteAsksForTheDraftOnlyOnTheOpenedPage() throws {
        let page = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/a.html", draftRevision: 4))
        XCTAssertEqual(page.absoluteString, "mokun-design://preview/s1/artifacts/a/a.html?view=design&draft=1&rev=4")
        XCTAssertTrue(DesignPreviewRoute.isDraft(page))
        let base = "http://127.0.0.1:9"
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: page, baseURL: base, openedPage: page)?.absoluteString,
            "\(base)/api/artifacts/s1/artifacts/a/a.html?view=design&draft=1",
            "the runtime ignores rev; only draft crosses"
        )
        let asset = try XCTUnwrap(URL(string: "style.css?draft=1&rev=4", relativeTo: page)?.absoluteURL)
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: asset, baseURL: base, openedPage: page)?.absoluteString,
            "\(base)/api/artifacts/s1/artifacts/a/style.css?view=design",
            "a page cannot ask for a draft of another file"
        )
        let plain = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/a.html"))
        XCTAssertEqual(
            DesignPreviewRoute.runtimeURL(for: page, baseURL: base, openedPage: plain)?.absoluteString,
            "\(base)/api/artifacts/s1/artifacts/a/a.html?view=design",
            "a draft the client did not open is not served"
        )
        XCTAssertFalse(DesignPreviewRoute.isDraft(plain))
    }

    func testAnEarlierVersionStillWinsOverNothingElse() throws {
        let version = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/a.html", version: "run-7"))
        XCTAssertEqual(version.query, "view=design&version=run-7")
        XCTAssertFalse(DesignPreviewRoute.isDraft(version))
    }

    func testTheSourceRouteAsksForTheDraftSourceOfOnePage() throws {
        let url = try XCTUnwrap(
            DesignPreviewRoute.draftSourceURL(baseURL: "http://127.0.0.1:9", sessionId: "s1", ref: "artifacts/my car/car.html")
        )
        XCTAssertEqual(
            url.absoluteString,
            "http://127.0.0.1:9/api/artifacts/s1/artifacts/my%20car/car.html?view=design&draft=1&source=1"
        )
        XCTAssertNil(DesignPreviewRoute.draftSourceURL(baseURL: "", sessionId: "s1", ref: "artifacts/a/a.html"))
        XCTAssertNil(DesignPreviewRoute.draftSourceURL(baseURL: "http://127.0.0.1:9", sessionId: "", ref: "artifacts/a/a.html"))
        XCTAssertNil(DesignPreviewRoute.draftSourceURL(baseURL: "http://127.0.0.1:9", sessionId: "s1", ref: "../a.html"))
    }

    // MARK: Source feed

    private func want(_ chars: Int, ref: String = "artifacts/car/car.html", chat: String = "s1") -> DesignDraftSourceFeed.Want {
        DesignDraftSourceFeed.Want(sessionId: chat, ref: ref, chars: chars)
    }

    func testTheFeedAsksOnceForTheNewestSizeAndPublishesIt() async {
        let feed = DesignDraftSourceFeed()
        feed.pause = { _ in }
        var asked: [DesignDraftSourceFeed.Want] = []
        var shown: [DesignDraftSource?] = []
        let read: (DesignDraftSourceFeed.Want) async -> String? = { asked.append($0); return "tail \($0.chars)" }
        let apply: (DesignDraftSource?) -> Void = { shown.append($0) }
        feed.follow(want(100), fetch: read, apply: apply)
        feed.follow(want(200), fetch: read, apply: apply)
        feed.follow(want(300), fetch: read, apply: apply)
        await feed.settled()
        XCTAssertEqual(asked, [want(300)], "the newest wish replaces the ones waiting")
        XCTAssertEqual(shown, [DesignDraftSource(ref: "artifacts/car/car.html", tail: "tail 300", chars: 300)])

        feed.follow(want(300), fetch: read, apply: apply)
        await feed.settled()
        XCTAssertEqual(asked.count, 1, "an unchanged size asks nothing")
    }

    func testTheFeedWaitsOutTheReloadIntervalBetweenRequests() async {
        let feed = DesignDraftSourceFeed()
        var clock = Date(timeIntervalSince1970: 1_000)
        var waits: [TimeInterval] = []
        feed.now = { clock }
        feed.pause = { waits.append($0); clock = clock.addingTimeInterval($0) }
        let read: (DesignDraftSourceFeed.Want) async -> String? = { _ in "x" }
        feed.follow(want(1), fetch: read) { _ in }
        await feed.settled()
        clock = clock.addingTimeInterval(0.2)
        feed.follow(want(2), fetch: read) { _ in }
        await feed.settled()
        XCTAssertEqual(waits.count, 1)
        XCTAssertEqual(waits.first ?? 0, DesignDraftPreview.minReloadInterval - 0.2, accuracy: 0.0001)
    }

    func testTheFeedDropsTheTextWhenThePageEndsOrChanges() async {
        let feed = DesignDraftSourceFeed()
        feed.pause = { _ in }
        var shown: [DesignDraftSource?] = []
        let read: (DesignDraftSourceFeed.Want) async -> String? = { "tail \($0.ref)" }
        feed.follow(want(10), fetch: read) { shown.append($0) }
        await feed.settled()
        feed.follow(want(10, ref: "artifacts/other/other.html"), fetch: read) { shown.append($0) }
        XCTAssertNil(shown.last ?? nil, "the old page's text leaves at once")
        await feed.settled()
        XCTAssertEqual(feed.current?.ref, "artifacts/other/other.html")
        feed.follow(nil, fetch: read) { shown.append($0) }
        XCTAssertNil(feed.current, "a draft that renders (or ends) takes the text away")
        XCTAssertNil(shown.last ?? nil)
    }

    func testAFailedReadKeepsTheTextOnScreen() async {
        let feed = DesignDraftSourceFeed()
        feed.pause = { _ in }
        var reply: String? = "first"
        let read: (DesignDraftSourceFeed.Want) async -> String? = { _ in reply }
        feed.follow(want(1), fetch: read) { _ in }
        await feed.settled()
        reply = nil
        feed.follow(want(2), fetch: read) { _ in }
        await feed.settled()
        XCTAssertEqual(feed.current?.tail, "first")
    }

    func testTheStoreFillsItsDraftSourceFromTheFeed() async {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.draftFeed.pause = { _ in }
        store.followDraftSource(want(42)) { _ in "const scene" }
        await store.draftFeed.settled()
        XCTAssertEqual(store.draftSource, DesignDraftSource(ref: "artifacts/car/car.html", tail: "const scene", chars: 42))
        store.followDraftSource(nil) { _ in nil }
        XCTAssertNil(store.draftSource)
    }

    // MARK: Gate

    func testActionsWaitWhileADraftIsOnScreen() {
        XCTAssertNil(DesignActionGate.reason(viewingEarlier: false, drafting: false))
        let drafting = DesignActionGate.reason(viewingEarlier: false, drafting: true)
        XCTAssertNotNil(drafting)
        XCTAssertNotEqual(drafting, DesignActionGate.reason(viewingEarlier: true, drafting: true), "an earlier version is the first thing to leave")
        XCTAssertNotEqual(drafting, DesignActionGate.reason(viewingEarlier: false, running: true))
    }

    func testTheStoreLocksItsActionsWhileDrafting() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        XCTAssertNil(store.actionLock())
        store.preview.show(target(rev: 1))
        XCTAssertTrue(store.isDrafting)
        XCTAssertNotNil(store.actionLock())
        store.preview.show(target(rev: nil))
        XCTAssertFalse(store.isDrafting)
        XCTAssertNil(store.actionLock())
    }

    // MARK: Paint

    func testAPageIsPaintedOnceSomethingIsVisibleOrWritten() {
        XCTAssertFalse(DesignPaintProbe.isPainted(DesignPaintReport(state: "complete", visible: 0, text: 0)))
        XCTAssertFalse(DesignPaintProbe.isPainted(DesignPaintReport(state: "loading", visible: 3, text: 40)))
        XCTAssertTrue(DesignPaintProbe.isPainted(DesignPaintReport(state: "interactive", visible: 1, text: 0)))
        XCTAssertTrue(DesignPaintProbe.isPainted(DesignPaintReport(state: "complete", visible: 0, text: 12)))
    }

    func testTheProbeAnswerDecodesOrIsNothing() {
        XCTAssertEqual(DesignPaintReport(["state": "complete", "visible": 2, "text": 9]), DesignPaintReport(state: "complete", visible: 2, text: 9))
        XCTAssertNil(DesignPaintReport(["state": "complete"]))
        XCTAssertNil(DesignPaintReport(nil))
    }

    func testAFinishedDraftHoldsThePreviewOnlyUntilItsPageIsListed() {
        let draft = DesignDraftStep(ref: "artifacts/a/a.html", revision: 3)
        XCTAssertEqual(DesignDraftPreview.settled(draft, listed: false, turnRunning: true), draft)
        XCTAssertNil(DesignDraftPreview.settled(draft, listed: true, turnRunning: true))
        XCTAssertNil(DesignDraftPreview.settled(draft, listed: false, turnRunning: false))
        XCTAssertNil(DesignDraftPreview.settled(nil, listed: false, turnRunning: true))
    }

    func testALoadHoldsThePreviousPictureUntilTheNewDocumentPaints() async throws {
        let host = DesignPreviewHost(keepsFrame: true)
        let transport = PaintTransport()
        host.transport = transport
        host.show(target(rev: nil, modifiedAt: 1))
        host.receive(.ready(url: "", title: "", scroll: .zero, viewport: .zero))
        host.didFinishLoad()
        try await until { host.paint.isPainted }
        XCTAssertTrue(host.paint.hasPainted)
        XCTAssertNil(host.paint.frame)

        transport.reports = [DesignPaintReport(state: "complete", visible: 0, text: 0)]
        host.show(target(rev: nil, modifiedAt: 2))
        try await until { host.paint.frame != nil }
        XCTAssertFalse(host.paint.isPainted)
        host.receive(.ready(url: "", title: "", scroll: .zero, viewport: .zero))
        host.didFinishLoad()
        try await until { transport.asked >= 1 }
        XCTAssertNotNil(host.paint.frame, "an empty document keeps the picture")
        transport.reports = [DesignPaintReport(state: "complete", visible: 2, text: 30)]
        try await until { host.paint.isPainted }
        XCTAssertNil(host.paint.frame)
    }

    private func until(_ condition: @MainActor () -> Bool) async throws {
        for _ in 0..<100 where !condition() { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(condition())
    }
}

@MainActor
private final class PaintTransport: DesignPreviewTransport {
    var reports: [DesignPaintReport] = []
    private(set) var asked = 0

    func deliver(_ message: [String: Any]) {}

    func paintReport() async -> DesignPaintReport? {
        asked += 1
        return reports.first
    }

    func snapshot() async -> NSImage? { NSImage(size: NSSize(width: 4, height: 4)) }
}
