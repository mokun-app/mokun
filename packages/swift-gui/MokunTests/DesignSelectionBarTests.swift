import XCTest
@testable import Mokun

/// The selection bar's pure parts: where it sits over the element, the sticky edit mode the Design tab arms,
/// and the page agent messages that mode adds (`deselected`, text runs).
@MainActor
final class DesignSelectionBarTests: XCTestCase {
    private let bar = CGSize(width: 300, height: 40)
    private let bounds = CGSize(width: 1000, height: 800)

    // MARK: Placement

    func testTheBarSitsAboveTheElementCenteredWithTheGap() {
        let placed = DesignSelectionBarPlacement.place(
            anchor: CGRect(x: 400, y: 300, width: 200, height: 50), bar: bar, bounds: bounds
        )
        XCTAssertEqual(placed.origin, CGPoint(x: 350, y: 300 - DesignSelectionBarPlacement.gap - 40))
        XCTAssertFalse(placed.isBelow)
    }

    func testTheBarFlipsBelowWhenThereIsNoRoomAbove() {
        let placed = DesignSelectionBarPlacement.place(
            anchor: CGRect(x: 400, y: 20, width: 200, height: 50), bar: bar, bounds: bounds
        )
        XCTAssertEqual(placed.origin.y, 70 + DesignSelectionBarPlacement.gap)
        XCTAssertTrue(placed.isBelow)
    }

    func testTheBarStaysInsideTheFrameOnBothSides() {
        let left = DesignSelectionBarPlacement.place(anchor: CGRect(x: 0, y: 300, width: 40, height: 20), bar: bar, bounds: bounds)
        XCTAssertEqual(left.origin.x, 0)
        let right = DesignSelectionBarPlacement.place(anchor: CGRect(x: 960, y: 300, width: 40, height: 20), bar: bar, bounds: bounds)
        XCTAssertEqual(right.origin.x, 700)
        let narrow = DesignSelectionBarPlacement.place(
            anchor: CGRect(x: 10, y: 300, width: 40, height: 20), bar: bar, bounds: CGSize(width: 200, height: 800)
        )
        XCTAssertEqual(narrow.origin.x, 0, "a frame narrower than the bar pins it to the left edge")
    }

    func testAnElementThatFillsTheFrameGetsTheBarInsideItsTop() {
        let placed = DesignSelectionBarPlacement.place(anchor: CGRect(x: 0, y: 0, width: 1000, height: 800), bar: bar, bounds: bounds)
        XCTAssertEqual(placed.origin.y, DesignSelectionBarPlacement.gap)
        XCTAssertTrue(placed.isBelow)
        let bottom = DesignSelectionBarPlacement.place(
            anchor: CGRect(x: 0, y: 90, width: 100, height: 40), bar: bar, bounds: CGSize(width: 1000, height: 100)
        )
        XCTAssertLessThanOrEqual(bottom.origin.y + 40, 100)
    }

    func testTheAgentsBoxIsDrawnAtTheDisplaysScale() {
        let rect = DesignPreviewRect(x: 100, y: 40, width: 200, height: 20)
        XCTAssertEqual(DesignSelectionBarPlacement.anchor(of: rect, scale: 0.5), CGRect(x: 50, y: 20, width: 100, height: 10))
    }

    // MARK: Sticky mode

    func testTheStickyModeStaysOnAfterAPickAndLeavesWithDeselected() throws {
        let host = DesignPreviewHost()
        let transport = RecordingTransport()
        host.transport = transport
        var picks = 0
        var deselects = 0
        host.onPicked = { _ in picks += 1 }
        host.onDeselected = { deselects += 1 }
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        host.setMode(.edit, sticky: true)
        XCTAssertEqual(transport.sent.last?["sticky"] as? Bool, true)
        XCTAssertEqual(transport.sent.last?["mode"] as? String, "edit")

        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        host.receive(.picked(pick))
        host.receive(.picked(pick))
        XCTAssertEqual(picks, 2, "every click picks")
        XCTAssertEqual(host.mode, .edit, "the mode stays on")
        host.setSelection("#cta")
        host.receive(.deselected)
        XCTAssertEqual(deselects, 1)
        XCTAssertEqual(host.mode, .edit)

        host.receive(.escape)
        XCTAssertEqual(deselects, 2, "Esc with a selection clears it, the mode stays")
        XCTAssertEqual(host.mode, .edit)
        host.setSelection(nil)
        var pageEscapes = 0
        host.onPageEscape = { pageEscapes += 1 }
        host.receive(.escape)
        XCTAssertEqual(pageEscapes, 1, "with nothing selected Esc is the owner's")

        transport.sent = []
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        let replayed = transport.sent.first { $0["type"] as? String == "setMode" }
        XCTAssertEqual(replayed?["sticky"] as? Bool, true, "a reload keeps the sticky mode")
    }

    func testAPageCannotDeselectOutsideTheStickyMode() {
        let host = DesignPreviewHost()
        var deselects = 0
        host.onDeselected = { deselects += 1 }
        host.receive(.deselected)
        host.setMode(.edit)
        host.receive(.deselected)
        XCTAssertEqual(deselects, 0)
    }

    func testTheHostKeepsTheSelectionBoxTheAgentReportsUntilTheSelectionChanges() {
        let host = DesignPreviewHost()
        let box = DesignPreviewRect(x: 1, y: 2, width: 30, height: 4)
        host.setSelection("#a")
        host.receive(.selectionRect(rect: box, viewport: CGSize(width: 800, height: 600)))
        XCTAssertEqual(host.selectionRect, box)
        host.setSelection("#a")
        XCTAssertEqual(host.selectionRect, box)
        host.setSelection("#b")
        XCTAssertNil(host.selectionRect, "another element has no box until the agent reports it")
    }

    func testTheDesignTabArmsTheStickyModeOnlyWhereAPageCanBePicked() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.open("site")
        XCTAssertFalse(store.wantsSelection, "no page shown")
        let page = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 10)
        store.units = [DesignPreviewUnit(sessionId: "s1", unit: "artifacts/a", modifiedAt: 10, pages: [page], exports: nil)]
        store.selectedPageId = page.id
        store.preview.show(DesignPreviewTarget(sessionId: "s1", ref: page.ref, version: nil, modifiedAt: 10, runtimeInstance: nil))
        XCTAssertTrue(store.wantsSelection)
        store.syncSelection()
        XCTAssertTrue(store.select.isArmed)
        XCTAssertEqual(store.preview.mode, .edit)
        XCTAssertTrue(store.preview.isSticky)

        store.versions.setPage(page)
        store.versions.show(DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s"))
        XCTAssertFalse(store.wantsSelection, "an earlier version is on screen")
        store.syncSelection()
        XCTAssertFalse(store.select.isArmed)
        XCTAssertEqual(store.preview.mode, DesignPreviewMode.none)

        store.versions.showCurrent()
        store.syncSelection()
        XCTAssertTrue(store.select.isArmed, "the mode comes back after the lock")
    }

    // MARK: Page modes

    func testABareKeyNamesAPageModeAndAChordNamesNone() {
        XCTAssertEqual(DesignPageMode.pressed("v", hasModifiers: false), .edit)
        XCTAssertEqual(DesignPageMode.pressed("C", hasModifiers: false), .comment)
        XCTAssertEqual(DesignPageMode.pressed("b", hasModifiers: false), .operate)
        XCTAssertNil(DesignPageMode.pressed("v", hasModifiers: true), "⌘V is Paste")
        XCTAssertNil(DesignPageMode.pressed("x", hasModifiers: false))
        XCTAssertNil(DesignPageMode.pressed("", hasModifiers: false))
    }

    func testTheModeKeysAreBareAndCollideWithNoOtherShortcut() {
        let modeShortcuts = DesignPageMode.allCases.map(\.shortcut)
        let modes = Set(modeShortcuts.map { MokunHotKeys.normalizeSpec($0.spec) })
        XCTAssertEqual(modes.count, 3)
        let others = MokunFixedShortcut.allCases.filter { !modeShortcuts.contains($0) }.map { MokunHotKeys.normalizeSpec($0.spec) }
        XCTAssertTrue(modes.isDisjoint(with: others))
        XCTAssertTrue(modes.isDisjoint(with: MokunHotKeyID.allCases.map { MokunHotKeys.normalizeSpec($0.defaultSpec) }))
        for shortcut in modeShortcuts { XCTAssertEqual(shortcut.keyboardShortcut.modifiers, []) }
    }

    private func armedStore() -> (select: DesignSelectStore, preview: DesignPreviewHost, comments: DesignCommentsStore, edits: DesignEditStore) {
        let select = DesignSelectStore()
        let preview = DesignPreviewHost()
        let comments = DesignCommentsStore()
        let edits = DesignEditStore()
        select.comments = comments
        select.edits = edits
        select.preview = preview
        preview.onPicked = { select.adopt($0) }
        return (select, preview, comments, edits)
    }

    func testEditIsTheDefaultModeAndOperateGivesThePageItsPointer() {
        let (select, preview, comments, edits) = armedStore()
        defer { withExtendedLifetime((comments, edits)) {} }
        XCTAssertEqual(select.pageMode, .edit)
        select.setArmed(true)
        XCTAssertEqual(preview.mode, .edit)
        XCTAssertTrue(preview.isSticky)
        select.setPageMode(.operate)
        XCTAssertEqual(preview.mode, DesignPreviewMode.none, "the page agent is off: no outline, no pick")
        XCTAssertFalse(select.acceptsPicks)
        select.setPageMode(.edit)
        XCTAssertEqual(preview.mode, .edit)
        XCTAssertTrue(preview.isSticky)
    }

    func testACommentModeClickOpensTheFormWithoutASelectionAndStaysInTheMode() throws {
        let (select, preview, comments, edits) = armedStore()
        defer { withExtendedLifetime(edits) {} }
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        select.setArmed(true)
        select.setPageMode(.comment)
        XCTAssertEqual(preview.mode, .comment)
        XCTAssertFalse(preview.isSticky)
        preview.receive(.picked(pick))
        XCTAssertNil(select.picked, "no selection bar")
        XCTAssertTrue(select.isCommentOnly)
        XCTAssertEqual(comments.pending?.selector, pick.selector)
        XCTAssertEqual(preview.mode, .comment, "the next click comments again")
        select.endComment()
        XCTAssertNil(comments.pending)
        XCTAssertFalse(select.isCommentOnly)
        XCTAssertEqual(select.pageMode, .comment)
    }

    func testChangingTheModeKeepsANoteBeingWritten() throws {
        let (select, preview, comments, edits) = armedStore()
        defer { withExtendedLifetime(edits) {} }
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        select.setArmed(true)
        select.setPageMode(.comment)
        preview.receive(.picked(pick))
        select.setPageMode(.operate)
        XCTAssertTrue(select.isCommentOnly, "the form stays")
        XCTAssertNotNil(comments.pending)
        XCTAssertEqual(preview.mode, DesignPreviewMode.none)
        select.setPageMode(.edit)
        XCTAssertNotNil(comments.pending)
        XCTAssertEqual(preview.mode, .edit)
        select.endComment()
        XCTAssertNil(select.pick, "nothing of the comment-only element is left")
    }

    func testChangingTheModeEndsASelectionButTurningArmedOffAndAnotherPageResetToEdit() throws {
        let (select, preview, comments, edits) = armedStore()
        defer { withExtendedLifetime((comments, edits)) {} }
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        select.setArmed(true)
        select.adopt(pick)
        XCTAssertNotNil(select.picked)
        select.setPageMode(.comment)
        XCTAssertNil(select.picked, "a pick belongs to Edit")
        select.setPageMode(.operate)
        select.reset()
        XCTAssertEqual(select.pageMode, .edit, "another design starts in Edit")
        XCTAssertFalse(select.isArmed)
        _ = preview
    }

    func testEscapeInThePageKeepsCommentModeOn() {
        let (select, preview, comments, edits) = armedStore()
        defer { withExtendedLifetime((comments, edits)) {} }
        preview.onEscape = { select.pageEscaped() }
        select.setArmed(true)
        select.setPageMode(.comment)
        preview.receive(.escape)
        XCTAssertEqual(preview.mode, .comment)
    }

    // MARK: Protocol

    func testDeselectedAndTextRunsDecode() {
        XCTAssertEqual(DesignPreviewAgentMessage.decode(["type": "deselected"]), .deselected)
        let runs = DesignPreviewAgentMessage.decode(["type": "textEdited", "selector": "h3", "text": "Ada: wrote", "runs": ["Ada:", " wrote"]])
        XCTAssertEqual(runs, .textEdited(selector: "h3", text: "Ada: wrote", runs: ["Ada:", " wrote"]))
        XCTAssertEqual(
            DesignPreviewAgentMessage.decode(["type": "textEdited", "selector": "h3", "runs": ["a", "b"]]),
            .textEdited(selector: "h3", text: "ab", runs: ["a", "b"]), "runs alone are enough"
        )
        XCTAssertEqual(
            DesignPreviewAgentMessage.decode(["type": "textEdited", "selector": "h3", "text": "x"]),
            .textEdited(selector: "h3", text: "x", runs: nil)
        )
        let picked = DesignPreviewAgentMessage.decode([
            "type": "picked", "purpose": "edit", "selector": "h3",
            "element": ["tag": "h3", "rect": ["x": 0, "y": 0, "width": 10, "height": 10]],
            "style": ["runs": ["Ada:", " wrote"], "style": ["font-size": "20px"]]
        ])
        guard case .picked(let pick) = picked else { return XCTFail("the pick decodes") }
        XCTAssertEqual(pick.runs, ["Ada:", " wrote"])
        XCTAssertNil(pick.text, "an element with runs has no single text")
        XCTAssertEqual(pick.style["font-size"], "20px")
    }

    func testTypingIntoRunsGoesOutAsRunsAndIsWrittenAsRuns() {
        let editing = DesignTextEditing(selector: "h3", runs: ["Ada:", " wrote"])
        let wire = DesignPreviewHostMessage.setTextEditing(editing).wireValue
        XCTAssertEqual(wire["runs"] as? [String], ["Ada:", " wrote"])
        XCTAssertNil(wire["text"])
        let request = DesignEditRequest.textRuns(selector: "h3", from: ["Ada:", " wrote"], to: ["Ada B.:", " wrote"])
        let runs = (request.wireValue["runs"] as? [[String: String]]) ?? []
        XCTAssertEqual(runs, [["from": "Ada:", "to": "Ada B.:"], ["from": " wrote", "to": " wrote"]])
        XCTAssertEqual(request.wireValue["kind"] as? String, "text")
        XCTAssertEqual(request.channel, "text")
        let sticky = DesignPreviewHostMessage.setMode(.edit, sticky: true).wireValue
        XCTAssertEqual(sticky["sticky"] as? Bool, true)
        XCTAssertNil(DesignPreviewHostMessage.setMode(.edit).wireValue["sticky"])
    }
}

@MainActor
private final class RecordingTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []

    func deliver(_ message: [String: Any]) { sent.append(message) }
}
