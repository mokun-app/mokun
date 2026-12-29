import MokunGUIKit
import CoreGraphics
import WebKit
import XCTest
@testable import Mokun

/// Direct manipulation on the page, ⌘Z on the page and the drafts of pages sub-agents write
/// (docs/tracker/Design-Everywhere-Plan.md, P18). The page agent's side is
/// `contracts/design-preview-agent.json`; the runtime's is `editDesignPage`.
@MainActor
final class DesignDirectEditTests: XCTestCase {
    private let ref = "artifacts/landing/index.html"

    private func target() -> DesignPreviewTarget {
        DesignPreviewTarget(sessionId: "s1", ref: ref, version: nil, modifiedAt: 1, runtimeInstance: "r1")
    }

    private func anchor(_ selector: String = "#cta") -> DesignPinAnchor {
        DesignPinAnchor(
            selector: selector, label: "button · Start", rect: DesignPreviewRect(x: 0, y: 0, width: 10, height: 10),
            viewportWidth: 1280, viewportHeight: 800
        )
    }

    private func spacing() -> DesignDirectEdit {
        DesignDirectEdit(edit: ["kind": "spacing", "selector": "#cta", "margin": ["top": "24px"]], selection: [])
    }

    private func reorder(to selector: String) -> DesignDirectEdit {
        DesignDirectEdit(
            edit: ["kind": "reorder", "selector": "#cta", "relativeTo": "#hero", "position": "before"], selection: [selector]
        )
    }

    /// A page the host shows, with its agent ready and a transport that records what it is told.
    private func readyHost() -> (DesignPreviewHost, GestureTransport) {
        let host = DesignPreviewHost()
        let transport = GestureTransport()
        host.transport = transport
        host.show(target())
        load(host)
        return (host, transport)
    }

    private func load(_ host: DesignPreviewHost) {
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "Landing", scroll: .zero, viewport: .zero))
    }

    private func settle() async {
        for _ in 0..<5 { await Task.yield() }
    }

    private func pick(_ id: String) throws -> DesignPreviewPick {
        let element: [String: Any] = [
            "tag": "button", "id": id, "classes": [], "attributes": [:], "text": "", "html": "<button id=\"\(id)\"></button>",
            "selector": "#\(id)",
            "rect": ["x": 0, "y": 0, "width": 10, "height": 10], "viewport": ["width": 1280, "height": 800],
            "path": [["tag": "button", "id": id, "idUnique": true, "nthOfType": 1, "ofType": 1]]
        ]
        let message: [String: Any] = [
            "type": "picked", "purpose": "edit", "element": element, "selector": "#\(id)",
            "label": "button · \(id)", "elements": [element]
        ]
        guard case .picked(let decoded) = try XCTUnwrap(DesignPreviewAgentMessage.decode(message)) else {
            throw NotAPick()
        }
        return decoded
    }

    private struct NotAPick: Error {}

    private struct Rig {
        let host: DesignPreviewHost
        let transport: GestureTransport
        let edits: DesignEditStore
        let select: DesignSelectStore
        let editor: DesignDirectEditor
        let client: HistoryClientFake
    }

    private func rig() -> Rig {
        let (host, transport) = readyHost()
        let client = HistoryClientFake()
        let edits = DesignEditStore()
        edits.preview = host
        edits.setPage(sessionId: "s1", ref: ref)
        let select = DesignSelectStore()
        select.preview = host
        select.edits = edits
        let editor = DesignDirectEditor()
        editor.client = client
        editor.preview = host
        editor.edits = edits
        editor.select = select
        return Rig(host: host, transport: transport, edits: edits, select: select, editor: editor, client: client)
    }

    // MARK: Switch

    func testTheGesturesAreOnWhileEditModeHoldsAnElementOffOtherwiseAndComeBackAfterALoad() {
        let rig = rig()
        XCTAssertFalse(rig.transport.directEditSwitches.contains(true), "nothing is selected yet")

        rig.edits.begin(DesignEditTarget(anchor: anchor(), text: nil, style: [:]))
        XCTAssertEqual(rig.transport.directEditSwitches, [true])
        XCTAssertTrue(rig.host.directEdit)

        // The page loads again: the agent forgot, the host says it once more.
        rig.host.reload()
        load(rig.host)
        XCTAssertEqual(rig.transport.directEditSwitches, [true, true])

        rig.edits.cancel()
        XCTAssertEqual(rig.transport.directEditSwitches, [true, true, false])
        XCTAssertFalse(rig.host.directEdit)
    }

    func testEnterOrTabWhileTypingEndsTheTypingAndWritesAtOnce() async {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.preview.transport = GestureTransport()
        store.preview.show(target())
        load(store.preview)
        let fake = DesignClientFake()
        store.edits.client = fake
        store.edits.settle = .seconds(60)
        store.edits.setPage(sessionId: "s1", ref: ref)
        store.edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        store.preview.receive(.textEdited(selector: "#cta", text: "Hi"))
        XCTAssertNotNil(store.preview.textEditing)

        store.preview.receive(.textDone(selector: "#other"))
        XCTAssertNotNil(store.preview.textEditing, "another element's Enter is not this typing")

        store.preview.receive(.textDone(selector: "#cta"))
        XCTAssertNil(store.preview.textEditing, "the typing ended")
        for _ in 0..<50 where fake.edited.isEmpty { await Task.yield() }
        XCTAssertEqual(fake.edited.filter { !$0.preview }.map(\.edit), [.text(from: "Hello", to: "Hi", selector: "#cta")])
        XCTAssertTrue(store.preview.directEdit, "the element stays selected with its handles")
    }

    func testTheAgentsTextDoneMessageDecodes() {
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "textDone", "selector": "#cta"]), .textDone(selector: "#cta"))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "textDone", "selector": ""]))
    }

    func testClearingTheSelectionSwitchesTheGesturesOff() {
        let rig = rig()
        rig.host.setSelection("#cta")
        rig.edits.begin(DesignEditTarget(anchor: anchor(), text: nil, style: [:]))
        rig.host.setSelection(nil)
        XCTAssertEqual(rig.transport.directEditSwitches, [true, false])
    }

    func testFineTuneSwitchesTheGesturesOffToo() async {
        let rig = rig()
        let fake = DesignClientFake()
        rig.edits.client = fake
        rig.edits.begin(DesignEditTarget(anchor: anchor(), text: nil, style: [:]))
        await rig.edits.startTweaks()
        XCTAssertEqual(rig.edits.mode, .editing, "an element's session already carries the page's tokens")
        rig.edits.end()
        await rig.edits.startTweaks()
        XCTAssertEqual(rig.transport.directEditSwitches.last, false, "Fine-tune has no element to drag")
    }

    // MARK: Writing

    func testAGestureIsWrittenAsTheAgentSentItAndItsSavedRulesShowOnThePage() async {
        let rig = rig()
        rig.client.editAnswers = [
            DesignEditAnswer(css: "#cta { margin-top: 24px !important; }", modifiedAtMs: 5_000),
            DesignEditAnswer(css: "#cta { margin-top: 24px !important; }", modifiedAtMs: 6_000)
        ]
        let gesture = spacing()
        rig.editor.apply(gesture)
        rig.editor.apply(gesture)
        await settle()

        XCTAssertEqual(rig.client.written.map { $0.edit }, [.direct(gesture), .direct(gesture)])
        XCTAssertEqual(rig.client.written.map { $0.preview }, [false, false])
        XCTAssertEqual(rig.client.written.map { $0.sessionId }, ["s1", "s1"])
        XCTAssertEqual(rig.client.written.map { $0.expected }, [1, 5_000], "each write names the write time the last one made")
        XCTAssertEqual(rig.host.savedCSS, "#cta { margin-top: 24px !important; }")
        XCTAssertNil(rig.editor.error)
    }

    func testAReorderKeepsTheMovedElementSelectedUnderItsNewSelectorEverywhere() async throws {
        let rig = rig()
        rig.select.start()
        try rig.select.adopt(pick("cta"))
        XCTAssertEqual(rig.select.picked?.anchor.selector, "#cta")
        rig.client.editAnswers = [DesignEditAnswer(css: "", modifiedAtMs: 5_000)]

        rig.editor.apply(reorder(to: "#list > li:nth-of-type(1)"))
        await settle()

        XCTAssertEqual(rig.host.selection, "#list > li:nth-of-type(1)")
        XCTAssertEqual(rig.select.picked?.anchor.selector, "#list > li:nth-of-type(1)")
        XCTAssertEqual(rig.select.pick?.selector, "#list > li:nth-of-type(1)")
        XCTAssertEqual(rig.select.pick?.element["selector"] as? String, "#list > li:nth-of-type(1)")
        XCTAssertEqual(rig.edits.target?.anchor.selector, "#list > li:nth-of-type(1)", "a later style change names the moved element")
    }

    func testUnsavedStyleDraftsShowAgainOnTopOfASavedGesture() async throws {
        let rig = rig()
        let fake = DesignClientFake()
        rig.edits.client = fake
        rig.select.start()
        try rig.select.adopt(pick("cta"))
        rig.edits.setStyle("color", "red")
        await settle()
        let previews = fake.edited.filter { $0.preview }.count
        XCTAssertEqual(previews, 1)
        rig.client.editAnswers = [DesignEditAnswer(css: "#cta { margin-top: 24px; }", modifiedAtMs: 5_000)]

        rig.editor.apply(spacing())
        await settle()

        XCTAssertEqual(fake.edited.filter { $0.preview }.count, 2, "the draft is previewed again on top of the saved rules")
    }

    func testARefusedGestureLoadsThePageAgainSaysWhyAndDropsTheOnesBehindIt() async {
        let rig = rig()
        rig.client.editFailure = DesignFailure(["success": false, "code": "stale"], fallback: "")
        let loads = rig.host.loadRevision

        rig.editor.apply(spacing())
        rig.editor.apply(reorder(to: "#a"))
        await settle()

        XCTAssertEqual(rig.client.written.count, 1, "a gesture made on the page as it was is not written onto the page as it is")
        XCTAssertEqual(
            rig.editor.error,
            String(localized: "The page changed in the meantime. Start this change again from the current page.")
        )
        XCTAssertGreaterThan(rig.host.loadRevision, loads, "the agent's drawing is not the page")

        rig.editor.clearError()
        XCTAssertNil(rig.editor.error)
    }

    func testTheEditRequestPassesTheGestureOn() {
        let gesture = reorder(to: "#a")
        XCTAssertTrue(NSDictionary(dictionary: DesignEditRequest.direct(gesture).wireValue).isEqual(to: gesture.edit))
        XCTAssertEqual(DesignEditRequest.direct(gesture).channel, "direct")
    }

    // MARK: A write and the loaded page

    private func stamped(_ modifiedAt: Double) -> DesignPreviewTarget {
        DesignPreviewTarget(sessionId: "s1", ref: ref, version: nil, modifiedAt: modifiedAt, runtimeInstance: "r1")
    }

    private var shownPage: DesignActionTarget { DesignActionTarget(sessionId: "s1", ref: ref) }

    func testAWriteThePageAlreadyShowsDoesNotLoadItAgain() {
        let (host, _) = readyHost()
        let loads = host.loadRevision
        host.noteOwnWrite(shownPage, based: 1, result: 5_000)
        host.noteOwnWrite(shownPage, based: 5_000, result: 6_000)
        host.show(stamped(6_000))
        XCTAssertEqual(host.loadRevision, loads)
        XCTAssertEqual(host.target?.modifiedAt, 6_000, "the next write names what is shown")

        host.show(stamped(9_000))
        XCTAssertGreaterThan(host.loadRevision, loads, "another writer's change loads")
    }

    func testOurWriteOnTopOfAnUnloadedChangeStillLoads() {
        let (host, _) = readyHost()
        let loads = host.loadRevision
        host.noteOwnWrite(shownPage, based: 4_000, result: 5_000)
        host.show(stamped(5_000))
        XCTAssertGreaterThan(host.loadRevision, loads)
    }

    func testAnotherWritersChangeWaitsWhileTheUserTypes() {
        let (host, transport) = readyHost()
        host.setTextEditing(DesignTextEditing(selector: "#cta", text: "Start"))
        host.receive(.textTyping(selector: "#cta"))
        let loads = host.loadRevision

        host.show(stamped(9_000))
        XCTAssertEqual(host.loadRevision, loads, "the typed words and the caret stay")
        XCTAssertNotNil(transport.sent.last { $0["type"] as? String == "setTextEditing" })

        host.setTextEditing(nil)
        XCTAssertGreaterThan(host.loadRevision, loads, "the typing ended: the change loads")
    }

    func testAPauseInTypingWritesWithoutLoadingAndKeepsTheTyping() async {
        let (host, _) = readyHost()
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.preview = host
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: ref)
        host.onTextEdited = { edits.adoptInlineText(selector: $0, text: $1, runs: $2) }
        host.onTyping = { edits.beganTyping(selector: $0) }
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        XCTAssertFalse(edits.isTyping)
        host.receive(.textTyping(selector: "#cta"))
        XCTAssertTrue(edits.isTyping, "the double-click hint goes before anything is typed")
        host.receive(.textEdited(selector: "#cta", text: "Hell", runs: nil))
        let loads = host.loadRevision

        await edits.flush()
        host.show(stamped(2_000))

        XCTAssertEqual(host.loadRevision, loads)
        XCTAssertTrue(host.isTyping)
        XCTAssertNotNil(host.textEditing)
    }

    func testAStaleRefusalOfAChangeThatNamesItsTargetIsMadeAgain() async {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: ref)
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: ["color": "#000000"]))
        client.editRefusals = [DesignFailure(["code": "stale", "modifiedAtMs": 700], fallback: "")]
        edits.setStyle("color", "#ff0000")
        await edits.flush()

        XCTAssertNil(edits.error)
        XCTAssertEqual(client.edited.filter { !$0.preview }.count, 2)
        XCTAssertFalse(edits.hasChanges)
    }

    func testARefusedChangeLeavesTheDraftsAtOnce() async {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: ref)
        edits.begin(DesignEditTarget(anchor: anchor("main > p:nth-of-type(2)"), text: "Hello", style: ["color": "#000000"]))
        client.editRefusals = [DesignFailure(["code": "stale", "modifiedAtMs": 700], fallback: "")]
        edits.setStyle("color", "#ff0000")
        await edits.flush()

        XCTAssertNotNil(edits.error)
        XCTAssertEqual(edits.styleValue("color"), "#000000")
        XCTAssertFalse(edits.hasChanges)
        edits.clearError()
        XCTAssertNil(edits.error)
    }

    func testThePagesUndoStackIsItsOwnNotTheWindows() {
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 200, height: 200), styleMask: [.titled], backing: .buffered, defer: true)
        window.isReleasedWhenClosed = false
        let web = DesignPreviewWKWebView(frame: .zero, configuration: WKWebViewConfiguration())
        window.contentView?.addSubview(web)
        XCTAssertNotNil(web.undoManager)
        XCTAssertFalse(web.undoManager === window.undoManager)
    }

    func testTheAgentsTextTypingMessageDecodes() {
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "textTyping", "selector": "#cta"]), .textTyping(selector: "#cta"))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "textTyping"]))
    }

    // MARK: ⌘Z

    func testTheKeyBelongsToThePageHistoryUnlessTheUserTypesInThePage() {
        let (host, _) = readyHost()
        XCTAssertFalse(host.historyKey(.undo), "nobody listens: the page's own")
        var steps: [DesignHistoryStep] = []
        host.onHistoryStep = { steps.append($0) }
        XCTAssertTrue(host.historyKey(.undo))
        XCTAssertTrue(host.historyKey(.redo))
        host.setTextEditing(DesignTextEditing(selector: "#cta", text: "Start"))
        XCTAssertTrue(host.historyKey(.undo), "a text element that is only selected is not being typed into")
        host.receive(.textTyping(selector: "#cta"))
        XCTAssertFalse(host.historyKey(.undo), "typing in the page undoes the typing")
        XCTAssertEqual(steps, [.undo, .redo, .undo])
        host.setTextEditing(nil)
        host.receive(.historyKey(.redo))
        XCTAssertEqual(steps, [.undo, .redo, .undo, .redo], "the chord typed in the page takes the same path")
    }

    // MARK: Child drafts

    private func run(status: String, steps: String) throws -> SubAgentRunPresentation {
        let json = """
        {"agentId":"dir-b","name":"dir-b","agentType":"general","title":"Direction B","brief":"B","status":"\(status)",
         "startedAt":1000,"steps":[\(steps)]}
        """
        return try JSONDecoder().decode(SubAgentRunPresentation.self, from: Data(json.utf8))
    }

    private func start(_ id: String, run: SubAgentRunPresentation?) -> StoreMessage {
        var message = StoreMessage(
            id: id, order: 1, role: .system, text: "▶ Sub-agent started", reasoning: nil, createdAt: 1_700_000_000_000,
            agentId: nil, toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil,
            documentAttachments: nil, isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        message.subAgentRun = run
        return message
    }

    private func draftStep(_ ref: String, revision: Int, phase: String = "running", visible: Bool = true) -> String {
        """
        {"id":"w\(revision)","toolName":"workspace_write","title":"Writing","icon":"write","phase":"\(phase)","startedAt":2000,
         "designDraft":{"ref":"\(ref)","revision":\(revision),"startedAt":2000,"visible":\(visible),"chars":900}}
        """
    }

    func testAStreamingWriteOfARunningSubAgentIsADraftTheMacFollows() throws {
        let running = try run(status: "running", steps: draftStep("artifacts/dirs/b.html", revision: 3))
        XCTAssertEqual(running.steps.first?.designDraft?.revision, 3, "the step decodes the draft like a turn step does")

        let messages = [
            start("a", run: try run(status: "completed", steps: draftStep("artifacts/dirs/a.html", revision: 9))),
            start("b", run: running),
            start("c", run: nil)
        ]
        let children = DesignDraftPreview.children(in: messages)
        XCTAssertEqual(children.map(\.ref), ["artifacts/dirs/b.html"], "only the runs still running, only their streaming steps")

        let finished = try run(
            status: "running", steps: draftStep("artifacts/dirs/b.html", revision: 3, phase: "completed")
        )
        XCTAssertTrue(DesignDraftPreview.children(in: [start("b", run: finished)]).isEmpty)
    }

    func testTheCanvasShowsTheDraftOfItsOwnPageAmongSeveralBeingWritten() {
        let a = DesignDraftStep(ref: "artifacts/dirs/a.html", revision: 2)
        let b = DesignDraftStep(ref: "artifacts/dirs/b.html", revision: 5)
        let c = DesignDraftStep(ref: "artifacts/dirs/c.html", revision: 1, visible: false)

        XCTAssertEqual(DesignDraftPreview.shown(in: nil, children: [a, b, c], page: ("s1", "artifacts/dirs/a.html")), a)
        XCTAssertEqual(DesignDraftPreview.shown(in: nil, children: [a, b, c], page: ("s1", "artifacts/dirs/b.html")), b)
        XCTAssertNil(DesignDraftPreview.shown(in: nil, children: [a, b], page: ("s1", "artifacts/dirs/z.html")), "never another page's")
        XCTAssertEqual(DesignDraftPreview.current(in: nil, children: [a, b]), b, "the newest without a page on screen")
        XCTAssertEqual(DesignDraftPreview.current(in: nil, children: [a, b], preferring: a.ref), a)
        XCTAssertEqual(DesignDraftPreview.pending(in: nil, children: [c]), c, "a draft that renders nothing yet is the one waited on")
        XCTAssertNil(DesignDraftPreview.pending(in: nil, children: [c, a]))
    }
}

@MainActor
private final class GestureTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []
    var directEditSwitches: [Bool] {
        sent.compactMap { $0["type"] as? String == "setDirectEdit" ? $0["enabled"] as? Bool : nil }
    }

    func deliver(_ message: [String: Any]) { sent.append(message) }
}
