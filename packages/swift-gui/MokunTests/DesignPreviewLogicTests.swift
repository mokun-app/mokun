import MokunGUIKit
import XCTest
import AppKit
@testable import Mokun

/// The Design tab's round-3 client logic: the catalog's default type (C1),
/// per-unit exports (C2), the "New version ready" offer, covers that reload
/// only when they changed, the Projects order, the select card's placement,
/// the generating state's label (C5), the brief echo (C6), the variant
/// presentation and the edit store's live-preview races. Tauri pins the same
/// rules in `design-catalog.test.ts` / `use-design-tab.test.tsx`.
@MainActor
final class DesignPreviewLogicTests: XCTestCase {
    func testTheCatalogDefaultTypeIsPreselectedNeverTheFirst() throws {
        let pack = DesignPack.decode(try json("""
        {"available": true, "defaultOutputType": "auto",
         "outputTypes": [{"id": "deck", "title": "Slides"}, {"id": "auto", "title": "Auto", "icon": "sparkle"}]}
        """))
        XCTAssertEqual(pack.defaultOutputType, "auto")
        var draft = DesignDraft()
        XCTAssertEqual(draft.selectedType(in: pack), "auto", "the runtime's default, not the first tile")
        draft.selectType("deck", in: pack)
        XCTAssertEqual(draft.selectedType(in: pack), "deck")

        let old = DesignPack.decode(try json(#"{"available": true, "outputTypes": [{"id": "deck"}]}"#))
        XCTAssertNil(old.defaultOutputType)
        XCTAssertNil(DesignDraft().selectedType(in: old), "an older runtime: nothing is forced")
        XCTAssertFalse(DesignDraft(brief: "A deck").canCreate(in: old, isCreating: false), "the user picks a type first")
        let unknown = DesignPack.decode(try json(#"{"defaultOutputType": "ghost", "outputTypes": [{"id": "deck"}]}"#))
        XCTAssertNil(unknown.defaultOutputType, "only a listed type can be the default")
    }

    func testShareOffersTheRuntimesFormatsPerUnit() throws {
        let units = DesignPreviewUnit.decodeList(try json("""
        {"units": [
          {"sessionId": "s1", "unit": "artifacts/deck", "exports": ["pdf", "pptx", "future"],
           "pages": [{"ref": "artifacts/deck/index.html", "absolutePath": "/p/index.html"}]},
          {"sessionId": "s1", "unit": "artifacts/site",
           "pages": [{"ref": "artifacts/site/index.html", "absolutePath": "/p/site.html"}]}
        ]}
        """))
        XCTAssertEqual(units[0].offeredExports, [.pdf, .pptx], "unknown formats drop out")
        XCTAssertEqual(units[1].offeredExports, DesignExportFormat.stillFormats, "an older runtime: every still format")
        XCTAssertEqual(units[0].label, "deck")
        XCTAssertNotEqual(DesignExportFormat.html.systemImage, "chevron.left.forwardslash.chevron.right", "distinct from Continue in Code")
    }

    func testANewerPageIsOfferedOnlyWhenTheUserLooksAtAnOlderOne() {
        let units = [
            unit("artifacts/a", [("artifacts/a/a.html", 5), ("artifacts/a/b.html", 9)]),
            unit("artifacts/c", [("artifacts/c/c.html", 2)], chat: "s2")
        ]
        XCTAssertEqual(DesignTabStore.newerPage(units: units, than: "s1/artifacts/a/a.html", chat: "s1"), "s1/artifacts/a/b.html")
        XCTAssertNil(DesignTabStore.newerPage(units: units, than: "s1/artifacts/a/b.html", chat: "s1"), "the newest is shown")
        XCTAssertNil(DesignTabStore.newerPage(units: units, than: nil, chat: "s1"))
    }

    func testPickingAPageStopsFollowingAndViewTheNewVersionFollowsAgain() async {
        let client = DesignPreviewClient()
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 5), ("artifacts/a/b.html", 9)])]
        let store = DesignTabStore(defaults: PreviewLogicDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        XCTAssertEqual(store.selectedPageId, "s1/artifacts/a/b.html")
        store.selectPage("s1/artifacts/a/a.html")
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 5), ("artifacts/a/b.html", 9), ("artifacts/a/c.html", 12)])]
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.newVersionPageId == nil { await Task.yield() }
        XCTAssertEqual(store.selectedPageId, "s1/artifacts/a/a.html", "the user's pick stays")
        XCTAssertEqual(store.newVersionPageId, "s1/artifacts/a/c.html")
        store.viewNewVersion()
        XCTAssertEqual(store.selectedPageId, "s1/artifacts/a/c.html")
        XCTAssertNil(store.newVersionPageId)
    }

    func testALinkToAVariantSelectsItAndAnotherPageStaysTheShownOne() async throws {
        let client = DesignPreviewClient()
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 5), ("artifacts/a/b.html", 9)])]
        let store = DesignTabStore(defaults: PreviewLogicDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        let shown = DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/b.html", version: nil, modifiedAt: 9, runtimeInstance: "r1")
        store.preview.show(shown)
        store.preview.didCommitLoad()
        store.preview.receive(.ready(url: try XCTUnwrap(shown.url).absoluteString, title: "B", scroll: .zero, viewport: .zero))

        // A link to a page that is no variant: it is what pins and Ask in chat act on.
        store.preview.didCommitLoad()
        let other = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/team.html"))
        store.preview.receive(.ready(url: other.absoluteString, title: "Team", scroll: .zero, viewport: .zero))
        XCTAssertEqual(store.selectedPageId, "s1/artifacts/a/b.html")
        XCTAssertEqual(store.shownPage?.ref, "artifacts/a/team.html")
        XCTAssertEqual(store.shownPage?.absolutePath, "/p/artifacts/a/team.html")
        XCTAssertEqual(store.shownPage?.label, "Team")

        // A link to a variant selects it.
        store.preview.didCommitLoad()
        let variant = try XCTUnwrap(DesignPreviewRoute.pageURL(sessionId: "s1", ref: "artifacts/a/a.html"))
        store.preview.receive(.ready(url: variant.absoluteString, title: "A", scroll: .zero, viewport: .zero))
        XCTAssertEqual(store.selectedPageId, "s1/artifacts/a/a.html")
        XCTAssertEqual(store.shownPage?.id, "s1/artifacts/a/a.html")
        let loads = store.preview.loadRevision
        store.preview.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/a.html", version: nil, modifiedAt: 5, runtimeInstance: "r1"))
        XCTAssertEqual(store.preview.loadRevision, loads, "the selection follows what is on screen without a reload")
    }

    func testCoversReloadOnlyWhenTheirProjectChanged() {
        let served = project("a", updatedAt: 1)
        let other = project("b", updatedAt: 2)
        let first = DesignTabStore.coverStamps([served, other], servedRoot: served.rootPath, filesRevision: 3)
        XCTAssertEqual(DesignCatalogPreviews.dueCovers(stamps: first, loaded: [:]).sorted(), ["a", "b"])
        let loaded = Dictionary(uniqueKeysWithValues: first.map { ($0.id, $0.stamp) })
        let written = DesignTabStore.coverStamps([served, other], servedRoot: served.rootPath, filesRevision: 4)
        XCTAssertEqual(DesignCatalogPreviews.dueCovers(stamps: written, loaded: loaded), ["a"], "a page write reloads the served project only")
        XCTAssertEqual(DesignCatalogPreviews.dueCovers(stamps: first, loaded: loaded), [])
    }

    func testCatalogPreviewsLoadOnceAndAnOlderRuntimeKeepsTheIcons() async {
        let client = DesignPreviewClient()
        let previews = DesignCatalogPreviews()
        previews.client = client
        previews.load([(.template, "t1"), (.system, "s1")])
        previews.load([(.template, "t1")])
        for _ in 0..<40 where previews.answered.count < 2 { await Task.yield() }
        XCTAssertEqual(client.catalogAsked.sorted(), ["system:s1", "template:t1"], "each preview is asked once")
        XCTAssertFalse(previews.isLoading(.template, "t1"))

        let old = DesignPreviewClient()
        old.catalogFails = true
        let fallback = DesignCatalogPreviews()
        fallback.client = old
        fallback.load([(.template, "t1"), (.template, "t2")])
        for _ in 0..<40 where !fallback.unsupported { await Task.yield() }
        XCTAssertTrue(fallback.unsupported)
        XCTAssertFalse(fallback.isLoading(.template, "t2"), "no spinner forever on an older runtime")
    }

    func testTemplateTilesAreDrawnInTheChosenSystemAndKeepThePlainPictureUntilItArrives() async {
        let client = DesignPreviewClient()
        client.catalogData = [
            DesignCatalogPreviewKind.template.key("t1"): pictureData(40),
            DesignCatalogPreviewKind.template.key("t1") + "@carbon": pictureData(200),
            DesignCatalogPreviewKind.system.key("s1"): pictureData(120)
        ]
        let previews = DesignCatalogPreviews()
        previews.client = client
        let entries: [(kind: DesignCatalogPreviewKind, id: String)] = [(.template, "t1"), (.system, "s1")]
        previews.load(entries)
        for _ in 0..<60 where previews.answered.count < 2 { await Task.yield() }
        let plain = previews.image(.template, "t1")
        XCTAssertNotNil(plain)

        previews.drawTemplates(in: "carbon")
        XCTAssertTrue(previews.image(.template, "t1") === plain, "the plain tile stays until the one in the system arrives")
        previews.load(entries)
        for _ in 0..<60 where previews.answered.count < 3 { await Task.yield() }
        XCTAssertEqual(client.catalogAsked.sorted(), ["system:s1", "template:t1", "template:t1@carbon"], "a system card is never drawn in a system")
        XCTAssertFalse(previews.image(.template, "t1") === plain)

        previews.drawTemplates(in: nil)
        previews.load(entries)
        for _ in 0..<10 { await Task.yield() }
        XCTAssertTrue(previews.image(.template, "t1") === plain, "leaving the system shows the plain tile again")
        XCTAssertEqual(client.catalogAsked.count, 3, "nothing is asked twice")
    }

    func testACatalogChangeForgetsEveryPictureOfAnEntryItDropsWhateverSystemDrewIt() async {
        let client = DesignPreviewClient()
        client.catalogData = [
            DesignCatalogPreviewKind.template.key("t1"): pictureData(40),
            DesignCatalogPreviewKind.template.key("t1") + "@carbon": pictureData(200)
        ]
        let previews = DesignCatalogPreviews()
        previews.client = client
        previews.load([(.template, "t1")])
        for _ in 0..<60 where previews.answered.count < 1 { await Task.yield() }
        previews.drawTemplates(in: "carbon")
        previews.load([(.template, "t1")])
        for _ in 0..<60 where previews.answered.count < 2 { await Task.yield() }

        previews.liveKeys = { Set() }
        previews.catalogChanged()
        XCTAssertNil(previews.image(.template, "t1"))
        XCTAssertTrue(previews.answered.isEmpty)
    }

    func testATransientFailureKeepsTheIconAndRetriesOnTheNextAsk() async {
        let client = DesignPreviewClient()
        client.catalogTransientFailures = 1
        let previews = DesignCatalogPreviews()
        previews.client = client
        previews.load([(.template, "t1"), (.template, "t2")])
        for _ in 0..<60 where previews.answered.count < 1 || previews.failed.isEmpty { await Task.yield() }
        XCTAssertFalse(previews.unsupported, "one dropped connection does not switch every preview off")
        XCTAssertEqual(previews.failed.count, 1)
        let failedId = previews.failed.first == DesignCatalogPreviewKind.template.key("t1") ? "t1" : "t2"
        XCTAssertFalse(previews.isLoading(.template, failedId), "the icon shows, no spinner forever")

        previews.load([(.template, "t1"), (.template, "t2")])
        for _ in 0..<60 where previews.answered.count < 2 { await Task.yield() }
        XCTAssertEqual(previews.answered.count, 2, "the failed one was asked again")
        XCTAssertTrue(previews.failed.isEmpty)
    }

    func testCatalogChangesNeverRaiseTheNumberOfRunningLoads() async {
        let client = DesignPreviewClient()
        client.slowCatalog = true
        let previews = DesignCatalogPreviews()
        previews.client = client
        let ids = (0..<20).map { (DesignCatalogPreviewKind.template, "t\($0)") }
        previews.load(ids)
        for _ in 0..<3 { await Task.yield() }
        previews.catalogChanged()
        previews.load(ids)
        previews.catalogChanged()
        previews.load(ids)
        for _ in 0..<400 where previews.answered.count < ids.count { await Task.yield() }
        XCTAssertEqual(previews.answered.count, ids.count)
        XCTAssertLessThanOrEqual(client.catalogPeak, DesignCatalogPreviews.parallelLoads)
    }

    /// A tiny PNG whose pixels are all `shade`: different shades are different pictures.
    private func pictureData(_ shade: UInt8) -> Data {
        let rep = NSBitmapImageRep(
            bitmapDataPlanes: nil, pixelsWide: 4, pixelsHigh: 4, bitsPerSample: 8, samplesPerPixel: 4,
            hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
        )!
        rep.bitmapData!.initialize(repeating: shade, count: rep.bytesPerRow * 4)
        return rep.representation(using: .png, properties: [:])!
    }

    func testACatalogChangeKeepsTheShownPicturesAndOnlyAChangedOneIsSwapped() async {
        let client = DesignPreviewClient()
        client.catalogData = [
            DesignCatalogPreviewKind.template.key("t1"): pictureData(40),
            DesignCatalogPreviewKind.system.key("s1"): pictureData(120)
        ]
        let previews = DesignCatalogPreviews()
        previews.client = client
        previews.load([(.template, "t1"), (.system, "s1")])
        for _ in 0..<60 where previews.answered.count < 2 { await Task.yield() }
        let shownT1 = previews.image(.template, "t1")
        let shownS1 = previews.image(.system, "s1")
        XCTAssertNotNil(shownT1)

        // The runtime now draws t1 differently (its content changed); s1 is the same picture.
        client.catalogData[DesignCatalogPreviewKind.template.key("t1")] = pictureData(200)
        previews.catalogChanged()
        XCTAssertTrue(previews.image(.template, "t1") === shownT1, "the picture stays while the runtime is asked again")
        XCTAssertFalse(previews.isLoading(.template, "t1"), "no skeleton flashes")
        XCTAssertFalse(previews.isLoading(.system, "s1"))

        for _ in 0..<80 where client.catalogAsked.count < 4 { await Task.yield() }
        for _ in 0..<10 { await Task.yield() }
        XCTAssertEqual(client.catalogAsked.count, 4, "both shown entries were asked again")
        XCTAssertFalse(previews.image(.template, "t1") === shownT1, "a changed picture is swapped in")
        XCTAssertTrue(previews.image(.system, "s1") === shownS1, "an identical answer swaps nothing")
    }

    func testACatalogChangeDropsOnlyThePicturesOfEntriesItNoLongerLists() async {
        let client = DesignPreviewClient()
        client.catalogData = [
            DesignCatalogPreviewKind.template.key("t1"): pictureData(40),
            DesignCatalogPreviewKind.system.key("s1"): pictureData(120)
        ]
        let previews = DesignCatalogPreviews()
        previews.client = client
        previews.load([(.template, "t1"), (.system, "s1")])
        for _ in 0..<60 where previews.answered.count < 2 { await Task.yield() }

        previews.liveKeys = { Set([DesignCatalogPreviewKind.template.key("t1")]) }
        previews.catalogChanged()
        XCTAssertNotNil(previews.image(.template, "t1"))
        XCTAssertNil(previews.image(.system, "s1"), "a removed system loses its picture")
        for _ in 0..<80 where client.catalogAsked.count < 3 { await Task.yield() }
        for _ in 0..<10 { await Task.yield() }
        XCTAssertEqual(client.catalogAsked.sorted(), ["system:s1", "template:t1", "template:t1"], "the removed entry is not asked again")
    }

    func testRevalidationKeepsAskOrderAndDropsWhatTheCatalogLost() {
        let asked = ["template:a", "system:b", "template:c"]
        let plan = DesignCatalogPreviews.revalidation(asked: asked, live: Set(["template:c", "template:a"]))
        XCTAssertEqual(plan.kept, ["template:a", "template:c"])
        XCTAssertEqual(plan.dropped, ["system:b"])
        let unknown = DesignCatalogPreviews.revalidation(asked: asked, live: nil)
        XCTAssertEqual(unknown.kept, asked, "without a catalog to compare with, nothing is dropped")
        XCTAssertTrue(unknown.dropped.isEmpty)
    }

    func testBoundedLoadsRunAFewAtATime() async {
        var running = 0
        var peak = 0
        await DesignCatalogPreviews.forEach(Array(0..<10), limit: 3) { _ in
            running += 1
            peak = max(peak, running)
            for _ in 0..<3 { await Task.yield() }
            running -= 1
        }
        XCTAssertLessThanOrEqual(peak, 3)
        XCTAssertGreaterThan(peak, 1, "they do run in parallel")
    }

    func testProjectsSortStarredFirstThenByTheRuntimesLastViewed() {
        // `updatedAt` is epoch seconds, `lastViewedAt` epoch milliseconds (runtime record).
        var starred = project("z", updatedAt: 1)
        starred.pinned = true
        var viewed = project("b", updatedAt: 2_000)
        viewed.lastViewedAt = 6_000_000
        let edited = project("a", updatedAt: 5_000)
        let all = [edited, viewed, starred]
        XCTAssertEqual(DesignTabStore.sorted(all, by: .lastViewed).map(\.id), ["z", "b", "a"], "never viewed falls back to edited")
        XCTAssertEqual(DesignTabStore.sorted(all, by: .lastEdited).map(\.id), ["z", "a", "b"])
        XCTAssertEqual(DesignTabStore.sorted(all, by: .name).map(\.id), ["z", "a", "b"])
        // This Mac's stamp (seconds) still orders a design the runtime has not stamped.
        XCTAssertEqual(DesignTabStore.sorted(all, by: .lastViewed, legacyViewed: ["a": 7_000]).map(\.id), ["z", "a", "b"])
        XCTAssertEqual(DesignTabStore.viewedAt(viewed, legacy: ["b": 99]), 6_000_000, "the runtime's stamp wins")
        let defaults = PreviewLogicDefaults()
        let store = DesignTabStore(defaults: defaults)
        store.open("b")
        store.setProjectLayout(.list)
        store.setProjectSort(.name)
        let relaunched = DesignTabStore(defaults: defaults)
        XCTAssertTrue(relaunched.legacyLastViewed.isEmpty, "opening no longer writes a client-only order")
        XCTAssertEqual(relaunched.projectLayout, .list)
        XCTAssertEqual(relaunched.projectSort, .name)
    }

    func testLastViewedComparesEditedSecondsWithViewedMillisecondsInOneUnit() {
        let now = 1_791_000_000.0
        // Viewed a week ago (ms) against never viewed but edited yesterday (s).
        var weekOld = project("viewed", updatedAt: now - 30 * 86_400)
        weekOld.lastViewedAt = (now - 7 * 86_400) * 1_000
        let fresh = project("edited", updatedAt: now - 86_400)
        XCTAssertEqual(
            DesignTabStore.sorted([weekOld, fresh], by: .lastViewed).map(\.id), ["edited", "viewed"],
            "a design edited after the other was last viewed comes first"
        )
        XCTAssertEqual(DesignTabStore.lastViewedSortKey(fresh, legacy: [:]), (now - 86_400) * 1_000)
    }

    func testOldLastViewedStampsRetireOnceTheRuntimeStampsTheDesign() {
        let defaults = PreviewLogicDefaults()
        defaults.set(["a": 20.0, "b": 30.0, "gone": 1.0], forKey: MokunDefaultsKey.designLastViewed)
        let store = DesignTabStore(defaults: defaults)
        var stamped = project("b", updatedAt: 1)
        stamped.lastViewedAt = 50_000
        store.retireLegacyLastViewed([project("a", updatedAt: 1), stamped])
        XCTAssertEqual(store.legacyLastViewed, ["a": 20])
        var both = project("a", updatedAt: 1)
        both.lastViewedAt = 60_000
        store.retireLegacyLastViewed([both, stamped])
        XCTAssertTrue(store.legacyLastViewed.isEmpty)
        XCTAssertNil(defaults.object(forKey: MokunDefaultsKey.designLastViewed), "the key goes with the last stamp")
    }

    func testABlankAddressIsNotAPage() {
        XCTAssertTrue(BrowserPane.isBlank("about:blank"))
        XCTAssertFalse(BrowserPane.isBlank("file:///p/a.html"))
    }

    func testTheGeneratingStateReadsTheLiveTurn() throws {
        XCTAssertEqual(DesignGeneratingPhase(state: nil), DesignGeneratingPhase(state: nil))
        XCTAssertFalse(DesignGeneratingPhase(state: nil).isRunning)
        var state = try PreviewFixtures.decodeAgentState()
        state.generating = true
        state.liveTurnPresentation = try JSONDecoder().decode(LiveTurnPresentation.self, from: Data("""
        {"turnId": "t", "startedAt": 1, "steps": [
          {"id": "1", "kind": "tool", "phase": "completed", "title": "Read brief", "summary": "", "icon": "read"},
          {"id": "2", "kind": "tool", "phase": "running", "title": "Write index.html", "summary": "", "icon": "write",
           "activity": "Writing the hero"}
        ]}
        """.utf8))
        let phase = DesignGeneratingPhase(state: state)
        XCTAssertTrue(phase.isRunning)
        XCTAssertEqual(phase.label, "Writing the hero", "the runtime's live activity, never a client phrase")
    }

    func testThePickedElementIsAdmittedIntoThePagesChatOnlyWhenAMessageIsSent() async throws {
        let client = DesignPreviewClient()
        let preview = DesignPreviewHost()
        preview.isExpanded = true
        let select = DesignSelectStore()
        select.client = client
        select.preview = preview
        select.start()
        select.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
        XCTAssertEqual(select.chatReference?.selector, "#cta", "the pick is the chat's context at once")
        XCTAssertTrue(client.admitted.isEmpty, "nothing reaches the runtime before a message is sent")
        let page = DesignPreviewPage(sessionId: "s2", ref: "artifacts/a/index.html", absolutePath: "/p/a", title: nil, modifiedAt: 1)
        let outcome = await select.admitChatReference(page: page, sessionId: "s2")
        guard case .attached = outcome else { return XCTFail("admitted") }
        XCTAssertEqual(client.admitted.map(\.ref), ["artifacts/a/index.html"])
        XCTAssertEqual(client.admitted.first?.selector, "#cta")
        XCTAssertEqual(client.admitted.first?.sessionId, "s2")
        XCTAssertEqual(client.admitted.first?.role, "button", "the element goes to the runtime as the agent described it")
        XCTAssertNil(select.chatReference, "it travels with that message only")
        XCTAssertTrue(select.hasSelection, "the pick stays; the page keeps its focus and its size")
        XCTAssertTrue(preview.isExpanded)
    }

    func testARefusedReferenceStaysForTheNextTry() async throws {
        let client = DesignPreviewClient()
        client.admitOutcome = .rejected(code: nil, reason: "That element is no longer on the page.")
        let select = DesignSelectStore()
        select.client = client
        select.preview = DesignPreviewHost()
        select.start()
        select.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
        let page = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/index.html", absolutePath: "/p/a", title: nil, modifiedAt: 1)
        let outcome = await select.admitChatReference(page: page, sessionId: "s1")
        guard case .rejected(_, let reason) = outcome else { return XCTFail("refused") }
        XCTAssertEqual(reason, "That element is no longer on the page.")
        XCTAssertNotNil(select.chatReference)
        XCTAssertTrue(select.hasSelection)
    }

    func testTheBriefEchoesUntilTheRuntimeSentIt() {
        let store = DesignTabStore(defaults: PreviewLogicDefaults())
        XCTAssertNil(store.pendingBrief(for: "p1"))
        store.briefDelivered(projectId: "p1")
        XCTAssertNil(store.pendingBrief(for: "p1"))
    }

    func testPresentingVariantsStepsWithTheArrowKeysAndWraps() {
        let urls = ["a", "b", "c"].map { URL(fileURLWithPath: "/p/\($0).html") }
        var playlist = PresentationPlaylist(urls: urls, index: 2)
        XCTAssertTrue(playlist.stepsWithArrows)
        XCTAssertEqual(playlist.step(1), urls[0])
        XCTAssertEqual(playlist.step(-1), urls[2])
        var single = PresentationPlaylist(urls: [urls[0]], index: 5)
        XCTAssertFalse(single.stepsWithArrows, "one page keeps the arrow keys for the page (a deck)")
        XCTAssertNil(single.step(1))
    }

    func testEditPreviewsLiveThroughTheAgentAndCancelDropsItWithoutAReload() async throws {
        let client = DesignPreviewClient()
        client.slowEdits = true
        let preview = DesignPreviewHost()
        let edits = DesignEditStore()
        edits.client = client
        edits.preview = preview
        edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        let target = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        edits.begin(DesignEditTarget(anchor: try XCTUnwrap(target.anchor), text: target.text, style: target.style))
        edits.setStyle("color", "#000000")
        for _ in 0..<80 where preview.previewCSS == nil { await Task.yield() }
        XCTAssertEqual(preview.previewCSS, "/* preview of #cta */", "the runtime's stylesheet goes to the page")

        edits.setStyle("color", "#111111")
        let loads = preview.loadRevision
        edits.cancel()
        XCTAssertEqual(edits.mode, .off)
        XCTAssertNil(preview.previewCSS, "the live preview leaves the page at once")
        for _ in 0..<80 { await Task.yield() }
        XCTAssertNil(preview.previewCSS, "a preview still on its way never shows")
        XCTAssertEqual(preview.loadRevision, loads, "no reload")
        XCTAssertFalse(edits.hasChanges)
    }

    // MARK: Helpers

    private func unit(_ name: String, _ pages: [(String, Double)], chat: String = "s1") -> DesignPreviewUnit {
        DesignPreviewUnit(
            sessionId: chat,
            unit: name,
            modifiedAt: pages.map(\.1).max() ?? 0,
            pages: pages.map { DesignPreviewPage(sessionId: chat, ref: $0.0, absolutePath: "/p/\($0.0)", title: nil, modifiedAt: $0.1) }
        )
    }

    private func project(_ id: String, updatedAt: Double) -> ChatProject {
        ChatProject(
            id: id, name: id, summary: "", instructions: nil, pinned: nil,
            rootPath: "/projects/\(id)", createdAt: 0, updatedAt: updatedAt, documents: [], readOnlyPaths: [],
            design: ChatProjectDesign(outputType: "website")
        )
    }

    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }
}

/// Defaults that never reach cfprefsd.
final class PreviewLogicDefaults: UserDefaults, @unchecked Sendable {
    private var values: [String: Any] = [:]

    override func object(forKey defaultName: String) -> Any? { values[defaultName] }
    override func bool(forKey defaultName: String) -> Bool { values[defaultName] as? Bool ?? false }
    override func string(forKey defaultName: String) -> String? { values[defaultName] as? String }
    override func set(_ value: Any?, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Bool, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Double, forKey defaultName: String) { values[defaultName] = value }
    override func removeObject(forKey defaultName: String) { values[defaultName] = nil }
}

@MainActor
final class DesignPreviewClient: DesignTabClient {
    var previews: [DesignPreviewUnit] = []
    var catalogFails = false
    /// The next asks fail like a dropped connection.
    var catalogTransientFailures = 0
    /// Each ask takes a few turns, so overlap shows in `catalogPeak`.
    var slowCatalog = false
    private var catalogRunning = 0
    private(set) var catalogPeak = 0
    var slowEdits = false
    private(set) var catalogAsked: [String] = []
    /// The picture the runtime answers per `DesignCatalogPreviewKind.key`; none answers nil.
    var catalogData: [String: Data] = [:]

    func designPack() async throws -> DesignPack { .empty }
    func designProjectCover(projectId: String) async throws -> DesignCover? { nil }
    func designPreviews(sessionId: String) async throws -> [DesignPreviewUnit] { previews }
    private(set) var focused: [String] = []
    func focusDesignChat(sessionId: String) async throws { focused.append(sessionId) }
    func importDesignSystem(path: String) async throws -> DesignSystemImportResult { DesignSystemImportResult(id: "") }
    func removeDesignSystem(id: String) async throws {}
    func renameDesignSystem(id: String, title: String) async throws -> String { title }
    private(set) var requested: [(kind: DesignActionKind, ref: String, second: DesignSecondVersion?)] = []
    func requestDesignAction(_ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?, view: DesignViewState, sessionId: String, clientMessageId: String, second: DesignSecondVersion?) async throws {
        requested.append((kind, ref, second))
    }
    func designCatalogPreview(kind: DesignCatalogPreviewKind, id: String, system: String?) async throws -> Data? {
        let key = DesignCatalogPreviews.pictureKey(kind, id, system: system)
        catalogAsked.append(key)
        if catalogFails { throw APIError.serverError("Unknown action: getDesignCatalogPreview") }
        if catalogTransientFailures > 0 {
            catalogTransientFailures -= 1
            throw URLError(.networkConnectionLost)
        }
        catalogRunning += 1
        catalogPeak = max(catalogPeak, catalogRunning)
        defer { catalogRunning -= 1 }
        for _ in 0..<(slowCatalog ? 6 : 1) { await Task.yield() }
        return catalogData[key]
    }
    func editDesignPage(ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String) async throws -> DesignEditAnswer {
        if slowEdits { for _ in 0..<20 { await Task.yield() } }
        guard preview, case .style(let selector, _) = edit else { return DesignEditAnswer() }
        return DesignEditAnswer(css: "/* preview of \(selector) */")
    }
    func listAlikeDesignElements(ref: String, selector: String, props: [String: String]?, previous: [String: String]?, sessionId: String) async throws -> DesignAlikeElements { DesignAlikeElements() }
    func designPageVersions(ref: String, sessionId: String) async throws -> [DesignPageVersion] { [] }
    func restoreDesignPageVersion(ref: String, runId: String, sessionId: String) async throws {}
    func designPageTokens(sessionId: String, ref: String) async throws -> DesignPageTokens { DesignPageTokens() }
    func designBoard(sessionId: String, title: String) async throws -> DesignBoardInfo { throw APIError.decodingError }
    func designPageThumbnail(sessionId: String, ref: String, device: String?) async throws -> String? { nil }
    func setDesignPageBoardHidden(sessionId: String, ref: String, hidden: Bool) async throws {}
    func showHiddenDesignPages(sessionId: String) async throws {}
    func addBriefFile(projectId: String, path: String) async throws {}
    func designSystemPreview(id: String) async throws -> DesignSystemPreview? { nil }
    func prepareDesignHandoff(projectId: String, target: String) async throws -> DesignHandoff {
        DesignHandoff(dir: "", target: target, prompt: "", designs: 0)
    }
    func addDesignSystemToLibrary(ref: String, sessionId: String) async throws -> String { "" }
    func exportDesignArtifact(sessionId: String, ref: String, format: DesignExportFormat, duration: Int?, device: String?) async throws -> DesignExportFile { DesignExportFile(data: Data()) }
    var admitOutcome: AttachActionOutcome = .attached(StoreAttachment(id: "att-2", label: "button · Start free trial.md", originalPath: "/tmp/b.md"))
    private(set) var admitted: [(ref: String, selector: String, role: String?, sessionId: String)] = []
    func admitDesignElementReference(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome {
        admitted.append((ref, pick.selector, pick.element["role"] as? String, sessionId))
        return admitOutcome
    }
    func prepareDesignSystemSetup(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupPrepared {
        throw APIError.serverError("Unknown action: prepareDesignSystemSetup")
    }
    func createDesignSystemSetupProject(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupCreated {
        throw APIError.serverError("Unknown action: createDesignSystemSetupProject")
    }
    func fetchDesignSource(url: String) async throws -> String {
        throw APIError.serverError("Unknown action: fetchDesignSource")
    }
    func listArtifactComments(sessionId: String, path: String) async throws -> DesignPins { .empty }
    func sendArtifactComments(
        sessionId: String, path: String, pinIds: [String]?, chatSessionId: String?, clientMessageId: String
    ) async throws -> DesignPins { .empty }
    func updateArtifactComments(
        sessionId: String, path: String, baseRevision: Int, ops: [DesignPinOp]
    ) async throws -> DesignPinsUpdate { DesignPinsUpdate(pins: .empty, conflict: false) }
}

// MARK: - Element names

@MainActor
final class DesignElementNameTests: XCTestCase {
    private struct Contract: Decodable {
        let kinds: [String: [String]]
        let fallback: String
        let labels: [String: String]
    }

    private func contract() throws -> Contract {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/design-element-names.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    func testTheTableIsTheContractsAndEachKindReadsItsEnglishWord() throws {
        let file = try contract()
        var expected: [String: String] = [:]
        for (kind, tags) in file.kinds { for tag in tags { expected[tag] = kind } }
        XCTAssertEqual(DesignElementName.kinds, expected)
        XCTAssertEqual(DesignElementName.kind(ofTag: "div"), file.fallback)
        for (kind, word) in file.labels { XCTAssertEqual(DesignElementName.word(forKind: kind), word) }
    }

    func testATagLabelReadsAsAPlainWordAndAnythingElseStays() {
        XCTAssertEqual(DesignElementName.plain("h1 · Welcome"), "Heading · Welcome")
        XCTAssertEqual(DesignElementName.plain("button · Sign in +2"), "Button · Sign in +2")
        XCTAssertEqual(DesignElementName.plain("button#buy"), "Button")
        XCTAssertEqual(DesignElementName.plain("div +3"), "Element +3")
        XCTAssertEqual(DesignElementName.plain("Hero section"), "Hero section")
        XCTAssertEqual(DesignElementName.plain("body > div.hero"), "body > div.hero")
        XCTAssertEqual(DesignElementName.plain(""), "")
    }
}
