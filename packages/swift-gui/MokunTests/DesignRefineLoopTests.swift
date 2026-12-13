import CoreGraphics
import XCTest
@testable import Mokun

/// The refine loop's client side (docs/tracker/Design-Everywhere-Plan.md, P18 part 1 and P11):
/// what the viewer shows rides on every request and reference, a Shift-click collects several
/// elements into one reference, and an outdated page is
/// marked. The Design preview and the chat Canvas share the models under test.
@MainActor
final class DesignRefineLoopTests: XCTestCase {
    private let page = DesignPreviewPage(
        sessionId: "s1", ref: "artifacts/landing/index.html", absolutePath: "/p/landing/index.html", title: nil, modifiedAt: 1
    )

    private func target(_ ref: String = "artifacts/landing/index.html") -> DesignPreviewTarget {
        DesignPreviewTarget(sessionId: "s1", ref: ref, version: nil, modifiedAt: 1, runtimeInstance: "r1")
    }

    /// A host that shows a page and has its agent ready.
    private func readyHost() -> DesignPreviewHost {
        let host = DesignPreviewHost()
        host.show(target())
        load(host)
        return host
    }

    /// The web view committed the load and the page's agent answered.
    private func load(_ host: DesignPreviewHost) {
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
    }

    private func element(_ id: String) -> [String: Any] {
        [
            "tag": "p", "id": id, "classes": [], "attributes": [:], "text": id, "html": "<p id=\"\(id)\">\(id)</p>",
            "rect": ["x": 0, "y": 0, "width": 10, "height": 10], "viewport": ["width": 1280, "height": 800],
            "path": [["tag": "p", "id": id, "idUnique": true, "nthOfType": 1, "ofType": 1]],
        ]
    }

    /// A `picked` message naming `ids` (the first is the primary).
    private func pick(_ ids: [String], purpose: String = "reference", collecting: Bool = false) throws -> DesignPreviewPick {
        let message: [String: Any] = [
            "type": "picked", "purpose": purpose, "element": element(ids[0]), "selector": "#\(ids[0])",
            "label": "p · \(ids[0])", "elements": ids.map(element), "collecting": collecting,
        ]
        guard case .picked(let decoded) = try XCTUnwrap(DesignPreviewAgentMessage.decode(message)) else {
            throw NotAPick()
        }
        return decoded
    }

    private struct NotAPick: Error {}

    // MARK: Wire

    func testAPickCarriesTheWholeSelectionPrimaryFirstAndAnOlderAgentsIsThePrimary() throws {
        let several = try pick(["a", "b", "c"])
        XCTAssertEqual(several.selection.compactMap { $0["id"] as? String }, ["a", "b", "c"])
        XCTAssertEqual(several.selector, "#a")
        let fixture = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "reference"))
        XCTAssertEqual(fixture.selection.count, 2, "the contract's multi-selection example decodes whole")

        let older = DesignPreviewAgentMessage.decode([
            "type": "picked", "purpose": "reference", "element": element("x"), "selector": "#x",
        ])
        guard case .picked(let single) = try XCTUnwrap(older) else { return XCTFail("picked") }
        XCTAssertEqual(single.selection.count, 1, "no `elements`: the selection is the element")

        let many = DesignPreviewAgentMessage.decode([
            "type": "picked", "purpose": "reference", "element": element("x"), "selector": "#x",
            "elements": (0..<20).map { element("e\($0)") },
        ])
        guard case .picked(let capped) = try XCTUnwrap(many) else { return XCTFail("picked") }
        XCTAssertEqual(capped.selection.count, designSelectionMaxElements, "a page cannot send more than the agent allows")
    }

    func testTheViewIsWhatTheHostShowsAndAFitWindowNamesNoDevice() {
        let host = readyHost()
        XCTAssertEqual(DesignViewState.current(of: host, version: nil), DesignViewState())
        XCTAssertTrue(DesignViewState.current(of: host, version: nil).wireValue.isEmpty, "a bare page says nothing, but the key is still sent")

        host.setDevice("phone") // a touch device loads the page again
        load(host)
        host.receive(.deck(index: 3, total: 9))
        let state = DesignViewState.current(of: host, version: "run-17")
        XCTAssertEqual(state.version, "run-17")
        XCTAssertEqual(state.slide, DesignViewState.Slide(index: 3, total: 9, title: nil), "zero-based, as the agent reports it")
        XCTAssertEqual(state.device, DesignViewState.Device(name: "Phone", width: 390, height: 844))
        let wire = state.wireValue
        XCTAssertEqual(wire["version"] as? String, "run-17")
        XCTAssertEqual((wire["slide"] as? [String: Any])?["index"] as? Int, 3)
        XCTAssertEqual((wire["slide"] as? [String: Any])?["total"] as? Int, 9)
        XCTAssertNil((wire["slide"] as? [String: Any])?["title"], "no title is invented")
        XCTAssertEqual((wire["device"] as? [String: Any])?["name"] as? String, "Phone")
        XCTAssertEqual((wire["device"] as? [String: Any])?["width"] as? Int, 390)
        XCTAssertNil(wire["motion"])
    }

    func testTheViewNamesTheFilmMomentAndItsScene() {
        let host = readyHost()
        host.receive(.motion(DesignMotionState(
            duration: 12,
            scenes: [DesignMotionScene(id: "hook", at: 0), DesignMotionScene(id: "reveal", at: 3.2)],
            time: 3.254, playing: false
        )))
        let motion = DesignViewState.current(of: host, version: nil).motion
        XCTAssertEqual(motion?.scene, "reveal")
        XCTAssertEqual(try XCTUnwrap(motion?.time), 3.254, accuracy: 0.001)
        let wire = DesignViewState.current(of: host, version: nil).wireValue["motion"] as? [String: Any]
        XCTAssertEqual(wire?["time"] as? Double, 3.25, "centiseconds are enough for a film moment")
        XCTAssertEqual(wire?["scene"] as? String, "reveal")
    }

    func testEveryDevicePresetHasAnEnglishNameAndItsSize() {
        XCTAssertNil(DesignViewState.Device(of: .fit))
        XCTAssertEqual(DesignViewState.Device(of: .tablet), DesignViewState.Device(name: "Tablet", width: 820, height: 1180))
        XCTAssertEqual(DesignViewState.Device(of: .desktop), DesignViewState.Device(name: "Desktop", width: 1280, height: 800))
    }

    // MARK: Collecting

    func testTheAgentsCollectingFlagKeepsTheModeAndACommentNeverCollects() throws {
        XCTAssertFalse(DesignPickCollecting.keepsMode(try pick(["a"])), "a plain click ends the mode")
        XCTAssertTrue(DesignPickCollecting.keepsMode(try pick(["a"], collecting: true)), "the first Shift-click starts collecting")
        XCTAssertFalse(DesignPickCollecting.keepsMode(try pick(["a", "b"])), "only the agent's flag decides, not the count")
        XCTAssertFalse(DesignPickCollecting.keepsMode(try pick(["a", "b"], purpose: "comment", collecting: true)))
    }

    func testTheHostKeepsTheModeWhileCollectingAndAPlainClickEndsItForBothSides() throws {
        let host = readyHost()
        let transport = RecordingTransport()
        host.transport = transport
        var collected: [Int] = []
        var emptied = 0
        var picked: [DesignPreviewPick] = []
        host.onCollected = { collected.append($0.selection.count) }
        host.onCollectionEmptied = { emptied += 1 }
        host.onPicked = { picked.append($0) }
        host.setMode(.reference)

        host.receive(.picked(try pick(["a"], collecting: true)))
        host.receive(.picked(try pick(["a", "b"], collecting: true)))
        XCTAssertEqual(collected, [1, 2])
        XCTAssertEqual(host.mode, .reference, "the mode stays on while the user collects")
        XCTAssertTrue(picked.isEmpty)

        host.receive(.selectionRect(rect: nil, viewport: CGSize(width: 1280, height: 800)))
        XCTAssertEqual(emptied, 1, "taking out the last element empties the collection")
        host.receive(.selectionRect(rect: nil, viewport: CGSize(width: 1280, height: 800)))
        XCTAssertEqual(emptied, 1, "and says so once")

        host.receive(.picked(try pick(["a", "b"], collecting: true)))
        transport.sent = []
        host.receive(.picked(try pick(["b"])))
        XCTAssertEqual(picked.map(\.selector), ["#b"], "a plain click replaces the selection")
        XCTAssertEqual(host.mode, DesignPreviewMode.none)
        XCTAssertEqual(transport.kinds, ["setMode"], "the host mirrors the end of the mode to the agent")
        XCTAssertEqual(transport.sent.first?["mode"] as? String, "none")
    }

    func testAPageThatLoadsAgainLosesTheCollectionAndSoDoesEscape() throws {
        let host = readyHost()
        var emptied = 0
        var escapes = 0
        host.onCollectionEmptied = { emptied += 1 }
        host.onEscape = { escapes += 1 }
        host.setMode(.edit)
        host.receive(.picked(try pick(["a"], collecting: true)))
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/landing/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        load(host)
        XCTAssertEqual(emptied, 1, "the new page has none of our selection")

        host.receive(.picked(try pick(["a"], collecting: true)))
        host.receive(.escape)
        XCTAssertEqual(escapes, 1)
        host.receive(.selectionRect(rect: nil, viewport: .zero))
        XCTAssertEqual(emptied, 1, "Esc ended the collecting: a late empty report adds nothing")
    }

    func testTheDesignTabCollectsAndReferencesTheWholeSelectionAsOneReference() async throws {
        let client = DesignClientFake()
        client.admitOutcome = .attached(StoreAttachment(id: "att-3", label: "3 elements.md", originalPath: "/tmp/c.md"))
        let host = readyHost()
        let transport = RecordingTransport()
        host.transport = transport
        let select = DesignSelectStore()
        select.client = client
        select.preview = host
        let view = DesignViewState(slide: DesignViewState.Slide(index: 1, total: 4, title: nil))
        select.viewState = { view }
        select.start()

        select.collect(try pick(["a", "b", "c"]))
        XCTAssertTrue(select.isCollecting)
        XCTAssertEqual(select.collectedCount, 3)
        XCTAssertNil(select.picked, "no card while collecting")
        XCTAssertTrue(select.isPicking, "picking goes on")

        XCTAssertEqual(select.chatReference?.selection.count, 3, "the whole collection is the chat's context")
        _ = await select.admitChatReference(page: page, sessionId: "s1")
        XCTAssertEqual(client.admitted.count, 1, "one reference for the selection, not three")
        XCTAssertEqual(client.admitted.first?.pick.selection.count, 3)
        XCTAssertEqual(client.admitted.first?.view, view)
        XCTAssertNil(select.chatReference)
        XCTAssertTrue(select.isCollecting, "the selection stays until its bar's x or Esc")
        select.cancelCollecting()
        XCTAssertFalse(select.isCollecting)
        XCTAssertFalse(select.isPicking)
        XCTAssertTrue(transport.kinds.contains("setMode"), "the mode ends")
        XCTAssertTrue(
            transport.sent.contains { $0["type"] as? String == "setSelection" && $0["selector"] is NSNull },
            "every outlined element goes"
        )
    }

    func testCancellingACollectionClearsTheSelectionAndEndsTheMode() throws {
        let host = readyHost()
        let transport = RecordingTransport()
        host.transport = transport
        let select = DesignSelectStore()
        select.preview = host
        select.start()
        select.collect(try pick(["a", "b"]))
        transport.sent = []
        select.cancelCollecting()
        XCTAssertFalse(select.isCollecting)
        XCTAssertFalse(select.isPicking)
        XCTAssertEqual(transport.kinds, ["setSelection", "setMode"], "every outlined element goes, then the mode")
        XCTAssertEqual(host.mode, DesignPreviewMode.none)

        select.start()
        select.collect(try pick(["a", "b"]))
        select.collectionEmptied()
        XCTAssertFalse(select.isCollecting, "the last element taken out")
        XCTAssertTrue(select.isPicking)
    }

    func testAPlainClickWhileCollectingOpensTheCardForThatOneElement() throws {
        let host = readyHost()
        let select = DesignSelectStore()
        select.preview = host
        select.start()
        select.collect(try pick(["a", "b"]))
        select.adopt(try pick(["c"]))
        XCTAssertFalse(select.isCollecting)
        XCTAssertEqual(select.pick?.selector, "#c")
        XCTAssertEqual(host.selection, "#c")
    }

    func testTheCanvasCollectsAndItsPickingEndsClearTheOutline() async throws {
        let design = ChatCanvasDesign()
        let host = readyHost()
        design.host = host
        design.show(page, drafting: false, offersReview: true)
        design.toggle(.ask)
        design.collect(try pick(["a", "b"]))
        XCTAssertEqual(design.collected?.selection.count, 2)
        design.collectionEmptied()
        XCTAssertNil(design.collected)

        design.collect(try pick(["a", "b"]))
        design.isPicking = false // Esc inside the page
        design.pickingEnded()
        XCTAssertNil(design.collected)
        XCTAssertNil(host.selection)

        design.toggle(.ask)
        design.collect(try pick(["a", "b"]))
        design.endPicking()
        XCTAssertNil(design.collected, "Cancel / Esc in the chrome drops it too")
        XCTAssertFalse(design.isPicking)
    }

    // MARK: Requests

    func testEveryDesignRequestCarriesTheViewAndADeriveItsMedium() async throws {
        let client = DesignClientFake()
        client.previews = [
            DesignPreviewUnit(sessionId: "s1", unit: "artifacts/landing", modifiedAt: 1, pages: [page])
        ]
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        store.selectPage(page.id)
        store.preview.show(target())
        load(store.preview)
        store.preview.receive(.deck(index: 2, total: 6))

        store.request(.improve, shownChat: "s1")
        store.request(.blend, other: page, shownChat: "s1")
        for _ in 0..<40 where client.requested.count < 2 { await Task.yield() }
        XCTAssertEqual(client.requested.map(\.kind), [.improve, .blend])
        XCTAssertEqual(client.requestedViews.map { $0.slide?.index }, [2, 2], "the slide on screen rides on every request")
    }

    func testTheCanvasRequestsWithItsView() async throws {
        let design = ChatCanvasDesign()
        let client = DesignClientFake()
        let host = readyHost()
        host.setDevice("tablet")
        load(host)
        design.host = host
        design.client = client
        design.show(page, drafting: false, offersReview: true)

        design.request(.improve, running: false)
        for _ in 0..<40 where client.requested.isEmpty { await Task.yield() }
        XCTAssertEqual(client.requested.first?.kind, .improve)
        XCTAssertEqual(client.requestedViews.first?.device?.name, "Tablet")
    }

    // MARK: Drift

    func testAnOutdatedPageCarriesWhatChangedAndAnUpToDateOneNothing() throws {
        let units = DesignPreviewUnit.decodeList([
            "units": [[
                "sessionId": "s1", "unit": "artifacts/a", "modifiedAt": 1,
                "pages": [
                    ["ref": "artifacts/a/old.html", "absolutePath": "/p/old.html", "modifiedAt": 1,
                     "drift": ["components": ["Button", "Card"], "tokens": ["--brand"]]],
                    ["ref": "artifacts/a/new.html", "absolutePath": "/p/new.html", "modifiedAt": 2],
                    ["ref": "artifacts/a/empty.html", "absolutePath": "/p/e.html", "modifiedAt": 2, "drift": ["components": [], "tokens": []]],
                ],
            ]],
        ])
        let pages = try XCTUnwrap(units.first).pages
        XCTAssertEqual(pages[0].drift, DesignPageDrift(components: ["Button", "Card"], tokens: ["--brand"]))
        XCTAssertNil(pages[1].drift)
        XCTAssertNil(pages[2].drift, "a flag with no names says nothing")
        let help = try XCTUnwrap(pages[0].drift).help
        XCTAssertTrue(help.contains("Button, Card"), "the tooltip lists the components")
        XCTAssertTrue(help.contains("--brand"), "and the variables")
        XCTAssertNil(DesignPageDrift.decode("outdated"))

        let board = DesignPageDrift.merged(units.flatMap(\.pages).compactMap(\.drift) + [DesignPageDrift(components: ["Card", "Hero"], tokens: ["--brand"])])
        XCTAssertEqual(board, DesignPageDrift(components: ["Button", "Card", "Hero"], tokens: ["--brand"]), "the board's header names each change once")
        XCTAssertNil(DesignPageDrift.merged([]))
    }

    func testTheCanvasListingKeepsTheDriftOfItsOwnPages() {
        let listing = DesignHandoffWire.decodePageListing([
            "units": [[
                "sessionId": "s1", "unit": "artifacts/a", "modifiedAt": 1,
                "pages": [
                    ["ref": "artifacts/a/old.html", "absolutePath": "/p/old.html", "modifiedAt": 1, "drift": ["components": ["Hero"], "tokens": []]],
                    ["ref": "artifacts/a/new.html", "absolutePath": "/p/new.html", "modifiedAt": 2],
                ],
            ]],
        ], sessionId: "s1")
        XCTAssertEqual(listing.drift, ["artifacts/a/old.html": DesignPageDrift(components: ["Hero"], tokens: [])])
    }

}

@MainActor
private final class RecordingTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []
    var kinds: [String] { sent.compactMap { $0["type"] as? String } }

    func deliver(_ message: [String: Any]) { sent.append(message) }
}
