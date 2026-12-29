import XCTest
@testable import Mokun

/// Comment pins of the Design tab preview (WP2.5): readers shaped like the
/// runtime results, op wire values, the one conflict re-apply, and the one
/// select mode on the page agent's pick. Tauri pins the same in
/// `use-design-comments.test.tsx`.
@MainActor
final class DesignCommentsTests: XCTestCase {
    private let anchorJSON = """
    {"selector": "main > h1", "label": "Heading", "rect": {"x": 10, "y": 20, "width": 300, "height": 40},
     "viewport": {"width": 1280, "height": 800}}
    """

    func testPinsDecodeTheRuntimeShape() throws {
        let pins = DesignPins.decode(try json("""
        {"success": true, "revision": 4, "comments": [
          {"id": "c1", "anchor": \(anchorJSON), "text": "Bigger", "author": "user", "resolved": false},
          {"id": "c2", "anchor": \(anchorJSON), "text": "Done", "author": "mokun", "resolved": true, "sentAt": "2026-10-08"},
          {"id": "c3", "anchor": {"label": "no selector"}, "text": "dropped"}
        ], "send": {"ids": ["c1"]}}
        """))
        XCTAssertEqual(pins.revision, 4)
        XCTAssertEqual(pins.pins.map(\.id), ["c1", "c2"])
        XCTAssertEqual(pins.openPins.map(\.id), ["c1"])
        XCTAssertEqual(pins.pins.last?.author, "mokun")
        XCTAssertEqual(pins.pins.last?.sentAt, "2026-10-08")
        XCTAssertEqual(pins.send?.ids, ["c1"])
        XCTAssertNil(DesignPins.decode(try json(#"{"revision": 1, "comments": [], "send": null}"#)).send)

        let anchor = try XCTUnwrap(pins.pins.first?.anchor)
        XCTAssertEqual(anchor.rect, DesignPreviewRect(x: 10, y: 20, width: 300, height: 40))
        XCTAssertEqual(anchor.viewportWidth, 1280)
        XCTAssertEqual(DesignPinAnchor.decode(try json(#"{"selector": "p"}"#))?.label, "p", "label falls back to the selector")
    }

    func testOpsCarryTheRuntimeWireShape() throws {
        let anchor = try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON)))
        let add = DesignPinOp.add(anchor: anchor, text: "Bigger").wireValue
        XCTAssertEqual(add["op"] as? String, "add")
        XCTAssertEqual(add["text"] as? String, "Bigger")
        XCTAssertEqual(DesignPinAnchor.decode(add["anchor"]), anchor, "the anchor round-trips")
        XCTAssertEqual(DesignPinOp.update(id: "c1", resolved: true).wireValue["resolved"] as? Bool, true)
        XCTAssertEqual(DesignPinOp.remove(id: "c1").wireValue["op"] as? String, "remove")
    }

    func testAPinPlacedOnAMotionPageCarriesItsMoment() async throws {
        let anchor = try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON)))
        let moment = DesignMotionMoment(at: 3.2504, scene: "reveal")
        let add = DesignPinOp.add(anchor: anchor, text: "Slower", moment: moment).wireValue
        XCTAssertEqual(add["at"] as? Double, 3.25, "milliseconds, like the runtime keeps them")
        XCTAssertEqual(add["scene"] as? String, "reveal")
        let plain = DesignPinOp.add(anchor: anchor, text: "Bigger").wireValue
        XCTAssertNil(plain["at"], "a pin on any other page has no moment")
        XCTAssertNil(plain["scene"])
        XCTAssertNil(DesignPinOp.add(anchor: anchor, text: "x", moment: DesignMotionMoment(at: 1, scene: nil)).wireValue["scene"])

        let pins = DesignPins.decode(try json("""
        {"revision": 2, "comments": [
          {"id": "m1", "anchor": \(anchorJSON), "text": "Slower", "at": 3.25, "scene": "reveal"},
          {"id": "m2", "anchor": \(anchorJSON), "text": "Earlier", "at": 0.5},
          {"id": "p1", "anchor": \(anchorJSON), "text": "Bigger"},
          {"id": "p2", "anchor": \(anchorJSON), "text": "Bad time", "at": -1, "scene": "hook"}
        ]}
        """))
        XCTAssertEqual(pins.pins.map(\.moment), [
            DesignMotionMoment(at: 3.25, scene: "reveal"), DesignMotionMoment(at: 0.5, scene: nil), nil, nil
        ])
        XCTAssertEqual(pins.pins.first?.moment?.caption, "0:03.2 · reveal")

        // The moment of the pick rides with the element until the pin is saved.
        let client = CommentsClientFake()
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.begin(anchor, moment: moment)
        XCTAssertEqual(comments.pendingMoment, moment)
        let saved = await comments.add(text: "Slower")
        XCTAssertTrue(saved)
        XCTAssertEqual(client.updates.last?.ops, [.add(anchor: anchor, text: "Slower", moment: moment)])
        XCTAssertNil(comments.pendingMoment)
        comments.begin(anchor)
        comments.cancelPending()
        XCTAssertNil(comments.pendingMoment)
    }

    func testAConflictReappliesOnceOnTheReturnedRevision() async {
        let client = CommentsClientFake()
        client.answers = [
            DesignPinsUpdate(pins: DesignPins(revision: 7), conflict: true),
            DesignPinsUpdate(pins: DesignPins(revision: 8), conflict: true),
            DesignPinsUpdate(pins: DesignPins(revision: 9), conflict: false)
        ]
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        let result = await comments.apply([.remove(id: "c1")], baseRevision: 3)
        XCTAssertEqual(client.updates.map(\.baseRevision), [3, 7], "one retry, never a loop")
        XCTAssertEqual(client.updates.last?.ops, [.remove(id: "c1")])
        XCTAssertNil(result, "a second conflict is a failure, never a success")
        XCTAssertEqual(comments.pins.revision, 8)
        XCTAssertNotNil(comments.error)
    }

    func testARefusedPinKeepsItsElementAndShowsTheReason() async throws {
        let client = CommentsClientFake()
        client.failure = "This page already holds 200 comments — resolve or remove some first."
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.begin(try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))))
        let saved = await comments.add(text: "bigger")
        XCTAssertFalse(saved)
        XCTAssertEqual(comments.pending?.label, "Heading", "the element stays for a retry")
        XCTAssertEqual(comments.error, client.failure, "the runtime's own words, without the transport prefix")

        client.failure = nil
        let retried = await comments.add(text: "bigger")
        XCTAssertTrue(retried)
        XCTAssertNil(comments.pending)
        comments.reopen("c1")
        for _ in 0..<20 where client.updates.count < 3 { await Task.yield() }
        XCTAssertEqual(client.updates.last?.ops, [.update(id: "c1", resolved: false)])
    }

    func testAFiledNoteKeepsItsCardUntilItGoesToMokun() async throws {
        let client = CommentsClientFake()
        client.answers = [DesignPinsUpdate(pins: DesignPins.decode(["revision": 1, "comments": [
            ["id": "c9", "anchor": ["selector": "h1", "label": "Heading"], "text": "shorter"]
        ]]), conflict: false)]
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.begin(try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))))
        let saved = await comments.add(text: "shorter")
        XCTAssertTrue(saved)
        XCTAssertEqual(comments.filedNoteId, "c9")
        XCTAssertNotNil(comments.pending, "the card stays")
        XCTAssertTrue(client.sent.isEmpty, "a note alone is not sent")
        let sent = await comments.sendFiledNote()
        XCTAssertTrue(sent)
        XCTAssertEqual(client.sent.map(\.pinIds), [["c9"]])
        comments.cancelPending()
        XCTAssertNil(comments.filedNoteId)
    }

    func testANoteBehindARunningTurnWaitsUntilItsOwnTurnStarts() async throws {
        let client = CommentsClientFake()
        var answer = DesignPins()
        answer.queued = true
        client.sendAnswer = answer
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.turnRunning(true)
        await comments.send(chatSessionId: "s1", pinIds: ["c1"])
        XCTAssertEqual(comments.queuedPinIds, ["c1"])
        XCTAssertTrue(comments.workingPinIds.isEmpty)
        comments.turnRunning(false)
        XCTAssertEqual(comments.queuedPinIds, ["c1"])
        comments.turnRunning(true)
        XCTAssertEqual(comments.workingPinIds, ["c1"])
        XCTAssertTrue(comments.queuedPinIds.isEmpty)
        comments.turnRunning(false)
        XCTAssertTrue(comments.workingPinIds.isEmpty)
    }

    func testOnePickOpensTheEditSessionAndTheCommentComposerBesideIt() throws {
        let comments = DesignCommentsStore()
        let edits = DesignEditStore()
        let select = DesignSelectStore()
        let preview = DesignPreviewHost()
        select.comments = comments
        select.edits = edits
        select.preview = preview
        let edit = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        select.adopt(edit)
        XCTAssertFalse(select.hasSelection, "a pick nobody asked for is page data, not a selection")

        select.start()
        XCTAssertEqual(preview.mode, .edit, "the agent captures the click")
        select.adopt(edit)
        XCTAssertTrue(select.hasSelection)
        XCTAssertEqual(preview.selection, "#cta", "the agent keeps the element outlined")
        XCTAssertEqual(edits.mode, .editing, "the edit session opens with the pick")
        XCTAssertNil(comments.pending, "the comment waits for its button")
        XCTAssertEqual(edits.target?.text, "Start free trial")
        XCTAssertEqual(edits.target?.style["font-size"], "16px")
        edits.setStyle("font-size", "20px")
        select.beginComment()
        XCTAssertTrue(select.isCommenting)
        XCTAssertEqual(edits.mode, .editing, "commenting does not end the edit")
        XCTAssertEqual(comments.pending?.selector, "#cta")
        XCTAssertEqual(comments.pending?.rect, DesignPreviewRect(x: 540, y: 380, width: 200, height: 48))
        select.endComment()
        XCTAssertNil(comments.pending)
        XCTAssertEqual(edits.styleValue("font-size"), "20px")

        select.close()
        XCTAssertNil(preview.selection)
        XCTAssertEqual(edits.mode, .off)
        select.start()
        XCTAssertTrue(select.isPicking)
        select.cancelPicking()
        XCTAssertFalse(select.isPicking, "Escape ends select mode")
        XCTAssertEqual(preview.mode, DesignPreviewMode.none)
    }

    func testAOneShotPickEndsTheModeButTheStickyModeStaysOn() throws {
        let select = DesignSelectStore()
        let preview = DesignPreviewHost()
        let comments = DesignCommentsStore()
        let edits = DesignEditStore()
        select.comments = comments
        select.edits = edits
        select.preview = preview
        defer { withExtendedLifetime((comments, edits)) {} }
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        select.start()
        select.adopt(pick)
        select.close()
        XCTAssertNil(select.picked, "the bar is closed")
        XCTAssertFalse(select.acceptsPicks, "the next element needs Select again")

        select.setArmed(true)
        XCTAssertEqual(preview.mode, .edit)
        XCTAssertTrue(preview.isSticky)
        select.adopt(pick)
        XCTAssertTrue(select.acceptsPicks, "a pick does not end the sticky mode")
        select.close()
        XCTAssertTrue(select.acceptsPicks, "closing the selection keeps the mode")
        select.adopt(pick)
        select.setArmed(false)
        XCTAssertNil(select.picked, "turning the mode off takes the selection")
        XCTAssertEqual(preview.mode, DesignPreviewMode.none)
    }

    func testARefusedPickExplainsAndKeepsPicking() throws {
        let select = DesignSelectStore()
        let preview = DesignPreviewHost()
        select.preview = preview
        preview.onPickRefused = { select.refusePick($0) }
        select.refusePick(.frame)
        XCTAssertNil(select.error, "no pick was asked for")

        select.start()
        preview.receive(.pickRefused(.frame))
        XCTAssertTrue(select.isPicking, "the page stays in edit mode for another pick")
        XCTAssertEqual(preview.mode, .edit)
        let frame = try XCTUnwrap(select.error)
        preview.receive(.pickRefused(.shadow))
        XCTAssertNotEqual(select.error, frame, "each reason says its own thing")

        select.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
        XCTAssertNil(select.error, "a pick that lands clears the notice")
    }

    func testSendAllSendsOnceWhileASendIsOnItsWay() async throws {
        let client = CommentsClientFake()
        client.answers = [DesignPinsUpdate(pins: DesignPins.decode(try json("""
        {"revision": 2, "comments": [{"id": "c1", "anchor": \(anchorJSON), "text": "bigger"}],
         "send": {"ids": ["c1"]}}
        """)), conflict: false)]
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.begin(try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))))
        let added = await comments.add(text: "bigger")
        XCTAssertTrue(added)
        XCTAssertEqual(comments.unsentCount, 1)
        async let first: Void = comments.send(chatSessionId: "s1")
        async let second: Void = comments.send(chatSessionId: "s1")
        _ = await (first, second)
        XCTAssertEqual(client.sent.count, 1, "a second click while sending never sends twice")
    }

    func testTheCardsSendSendsOnlyItsOwnComment() async throws {
        let client = CommentsClientFake()
        let both = DesignPins.decode(try json("""
        {"revision": 3, "comments": [
          {"id": "c1", "anchor": \(anchorJSON), "text": "older"},
          {"id": "c2", "anchor": \(anchorJSON), "text": "bigger"}],
         "send": {"ids": ["c1", "c2"]}}
        """))
        client.answers = [
            DesignPinsUpdate(pins: DesignPins.decode(try json("""
            {"revision": 2, "comments": [{"id": "c1", "anchor": \(anchorJSON), "text": "older"}],
             "send": {"ids": ["c1"]}}
            """)), conflict: false),
            DesignPinsUpdate(pins: both, conflict: false)
        ]
        client.sendAnswer = DesignPins(revision: 4, pins: both.pins)
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        comments.begin(try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))))
        _ = await comments.add(text: "older")
        comments.begin(try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))))
        let added = await comments.add(text: "bigger")
        XCTAssertTrue(added)
        await comments.send(chatSessionId: "s1", pinIds: ["c2"])
        XCTAssertEqual(client.sent.count, 1)
        XCTAssertEqual(client.sent.first?.pinIds, ["c2"], "only the new pin goes")
        XCTAssertEqual(client.sent.first?.chatSessionId, "s1")
        XCTAssertEqual(client.focused, ["s1"], "the chat that answers is shown first")
        XCTAssertEqual(comments.pins.revision, 4, "the pins the runtime left are shown")
        XCTAssertEqual(client.updates.count, 2, "the runtime marks the pins sent, not the client")
    }

    func testASentCommentCanBeSentAgainWhileNothingIsWaitingForTheBulkSend() async throws {
        let client = CommentsClientFake()
        let sentOnly = DesignPins.decode(try json("""
        {"revision": 4, "comments": [
          {"id": "c1", "anchor": \(anchorJSON), "text": "older", "sentAt": "2026-01-01T00:00:00Z"}]}
        """))
        XCTAssertNil(sentOnly.send, "every pin is sent: the bulk Send has nothing to say")
        client.answers = [DesignPinsUpdate(pins: sentOnly, conflict: false)]
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        _ = await comments.apply([.remove(id: "x")], baseRevision: 3)
        await comments.send(chatSessionId: "s1", pinIds: ["c1"])
        XCTAssertEqual(client.sent.first?.pinIds, ["c1"])
    }

    func testARefusedSendShowsTheRuntimesReason() async throws {
        let client = CommentsClientFake()
        client.sendFailure = "Nothing to send"
        let comments = DesignCommentsStore()
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        await comments.send(chatSessionId: "s1", pinIds: ["c1"])
        XCTAssertEqual(comments.error, "Nothing to send")
    }

    // MARK: - Answers that outlive the page they were asked on

    func testACommentAnswerForAPageTheUserLeftIsDropped() async throws {
        let client = CommentsClientFake()
        let comments = DesignCommentsStore()
        client.answers = [DesignPinsUpdate(pins: DesignPins.decode(try json("""
        {"revision": 5, "comments": [{"id": "c1", "anchor": \(anchorJSON), "text": "bigger"}]}
        """)), conflict: false)]
        comments.client = client
        comments.setTarget(sessionId: "s1", path: "artifacts/a.html")
        client.beforeUpdate = { comments.setTarget(sessionId: "s1", path: "artifacts/b.html") }
        _ = await comments.apply([.remove(id: "c1")], baseRevision: 4)
        XCTAssertEqual(comments.pins, .empty, "page A's answer never lands on page B")
    }

    func testAPinWhoseElementIsGoneIsListedButNeverMarked() throws {
        let pins = DesignPins.decode(try json("""
        {"revision": 2, "comments": [
          {"id": "c1", "anchor": \(anchorJSON), "text": "gone", "detached": true},
          {"id": "c2", "anchor": \(anchorJSON), "text": "here"}]}
        """))
        XCTAssertEqual(pins.openPins.map(\.id), ["c1", "c2"], "the panel lists both")
        XCTAssertEqual(DesignPreviewMarker.openPins(pins).map(\.n), [1], "the page marks only the one that is still there")
        XCTAssertEqual(DesignPreviewMarker.openPins(pins).count, 1)
    }

    func testAnEditSavesAgainstTheWriteTimeItSawAndSaysWhatToDoWhenTheyDiffer() async throws {
        let client = CommentsClientFake()
        let host = DesignPreviewHost()
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a.html", version: nil, modifiedAt: 5_000, runtimeInstance: nil))
        let edits = DesignEditStore()
        edits.client = client
        edits.preview = host
        edits.setPage(sessionId: "s1", ref: "artifacts/a.html")
        let target = DesignEditTarget(anchor: try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))), text: "Hello", style: [:])
        edits.begin(target)
        edits.draftText = "Hi"
        await edits.flush()
        XCTAssertEqual(client.baselines, [5_000], "the page's write time as the listing showed it")
        XCTAssertEqual(client.edited.last?.edit, .text(from: "Hello", to: "Hi", selector: "main > h1"))

        edits.begin(target)
        edits.draftText = "Hey"
        await edits.flush()
        XCTAssertEqual(client.baselines.last ?? nil, 6_000, "the next change builds on the previous answer")

        edits.begin(target)
        edits.draftText = "Yo"
        client.staleEdit = true
        await edits.flush()
        XCTAssertEqual(edits.mode, .editing, "the drafts stay")
        XCTAssertTrue(edits.hasChanges, "refused words stay with the user")
        XCTAssertEqual(edits.draftText, "Yo")
        XCTAssertTrue(edits.error?.contains("changed in the meantime") == true)

        edits.dropPending()
        edits.setStyle("color", "#ff0000")
        await edits.flush()
        XCTAssertFalse(edits.hasChanges, "a refused look leaves the page")
    }

    func testFineTuneStaysOpenOnTheSavedValuesAndReadsBeforeItClaimsNothing() async throws {
        let client = CommentsClientFake()
        client.tokenPages = [
            [],
            DesignToken.decodeList(try json(##"{"tokens": [{"name": "--accent", "value": "#d9480f", "kind": "color"}]}"##)),
            DesignToken.decodeList(try json(##"{"tokens": [{"name": "--accent", "value": "#000000", "kind": "color", "edited": true}]}"##))
        ]
        let edits = DesignEditStore()
        edits.client = client
        edits.setPage(sessionId: "s1", ref: "artifacts/a.html")
        for _ in 0..<5 { await Task.yield() }
        await edits.startTweaks()
        XCTAssertFalse(edits.isLoadingTokens)
        XCTAssertEqual(edits.tokens.map(\.name), ["--accent"])
        edits.setToken("--accent", "#000000")
        XCTAssertTrue(edits.hasChanges)
        await edits.flush()
        XCTAssertEqual(edits.mode, .tweaking, "writing does not close Fine-tune")
        XCTAssertEqual(edits.tokenValue(try XCTUnwrap(edits.tokens.first)), "#000000", "the control keeps showing what was written")
        XCTAssertFalse(edits.hasChanges)
    }

    func testFlushThenRunsAtOnceWithNothingToWriteAndAfterTheWriteOtherwise() async throws {
        let edits = DesignEditStore()
        let client = CommentsClientFake()
        edits.client = client
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: "artifacts/a.html")
        var ran = 0
        edits.flushThen { ran += 1 }
        XCTAssertEqual(ran, 1, "nothing to write runs at once")

        edits.begin(DesignEditTarget(anchor: try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))), text: "Hello", style: [:]))
        edits.draftText = "Hi"
        edits.flushThen { ran += 1 }
        XCTAssertEqual(ran, 1, "the change is written first")
        for _ in 0..<200 where ran < 2 { await Task.yield() }
        XCTAssertEqual(ran, 2)
        XCTAssertEqual(client.edited.filter { !$0.preview }.map(\.edit), [.text(from: "Hello", to: "Hi", selector: "main > h1")])
        XCTAssertFalse(edits.hasChanges)
    }

    func testVersionsReadForAPageTheUserLeftAreDropped() async throws {
        let client = CommentsClientFake()
        client.pageVersions = [DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s")]
        let versions = DesignVersionsStore()
        versions.client = client
        let a = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a.html", absolutePath: "/a", title: nil, modifiedAt: 1)
        let b = DesignPreviewPage(sessionId: "s1", ref: "artifacts/b.html", absolutePath: "/b", title: nil, modifiedAt: 1)
        versions.setPage(a)
        XCTAssertFalse(versions.hasLoaded, "unknown is not empty")
        client.duringVersions = { versions.setPage(b) }
        await versions.load()
        XCTAssertEqual(versions.versions, [], "page A's list never shows under page B")
        XCTAssertFalse(versions.hasLoaded)
    }

    func testCssColorsReadEveryFormTheTokensUse() throws {
        func rgb(_ css: String) -> [Double]? {
            DesignCSSColor.parse(css).map { [$0.red, $0.green, $0.blue, $0.alpha].map { ($0 * 1000).rounded() / 1000 } }
        }
        XCTAssertEqual(rgb("#f00"), [1, 0, 0, 1])
        XCTAssertEqual(rgb("#ff000080")?.last, 0.502)
        XCTAssertEqual(rgb("#f008")?.last, 0.533)
        XCTAssertEqual(rgb("rgb(255 0 0 / 50%)")?.last, 0.5)
        XCTAssertEqual(rgb("rgb(100%, 0%, 0%)"), [1, 0, 0, 1])
        XCTAssertEqual(rgb("hsl(0, 100%, 50%)"), [1, 0, 0, 1])
        XCTAssertEqual(rgb("hsl(120deg 100% 25%)"), [0, 0.5, 0, 1])
        XCTAssertEqual(rgb("hsla(240, 100%, 50%, 0.25)"), [0, 0, 1, 0.25])
        XCTAssertEqual(rgb("transparent")?.last, 0)
        for bad in ["#ff", "#gggggg", "rgb(1, 2)", "hsl(0, 1, 2)", "oklch(0.5 0.1 20)", "red", ""] {
            XCTAssertNil(DesignCSSColor.parse(bad), bad)
        }
    }

    func testActionsWaitForTheCurrentFileAndForMokunToFinish() {
        XCTAssertNil(DesignActionGate.reason(viewingEarlier: false, running: false))
        XCTAssertNotNil(DesignActionGate.reason(viewingEarlier: true))
        XCTAssertNotNil(DesignActionGate.reason(viewingEarlier: false, running: true))
        XCTAssertNotEqual(DesignActionGate.reason(viewingEarlier: true), DesignActionGate.reason(viewingEarlier: false, running: true))
    }

    func testRecordingsAskForTheDeviceViewAndStillsAskForNothing() {
        func names(_ format: DesignExportFormat, _ duration: Int?, _ device: String?) -> [String] {
            MokunAPIService.recordingQuery(format: format, duration: duration, device: device).map { "\($0.name)=\($0.value ?? "")" }
        }
        XCTAssertEqual(names(.mp4, 10, "phone"), ["duration=10", "device=phone"])
        XCTAssertEqual(names(.gif, nil, "fit"), [], "fit is the runtime's default view")
        XCTAssertEqual(names(.pdf, 10, "phone"), [])
    }

    // MARK: - The store: actions on what is shown

    private func shownStore(client: CommentsClientFake) -> (DesignTabStore, DesignPreviewPage) {
        let store = DesignTabStore(defaults: UserDefaults(suiteName: UUID().uuidString) ?? .standard)
        store.client = client
        store.open("p1")
        let page = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 10)
        store.units = [DesignPreviewUnit(sessionId: "s1", unit: "artifacts/a", modifiedAt: 10, pages: [page], exports: nil)]
        store.selectedPageId = page.id
        store.versions.setPage(page)
        return (store, page)
    }

    func testRequestsActOnTheCurrentFileOnlyAndCarryOneIdPerAction() async {
        let client = CommentsClientFake()
        let (store, _) = shownStore(client: client)
        store.versions.show(DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s"))
        XCTAssertNotNil(store.actionLock())
        store.request(.improve, shownChat: "s1")
        for _ in 0..<20 { await Task.yield() }
        XCTAssertEqual(client.requested.count, 0, "an earlier version is on screen: nothing is asked of the current file")

        store.versions.showCurrent()
        XCTAssertNil(store.actionLock())
        store.request(.improve, shownChat: "s1")
        store.request(.improve, shownChat: "s1")
        for _ in 0..<40 where client.requested.count < 2 { await Task.yield() }
        XCTAssertEqual(client.requested.count, 2)
        XCTAssertEqual(Set(client.clientMessageIds).count, 2, "each user action names itself")
    }

    func testAnActionOnOneVersionIsNotTheSamePageAsOnAnother() {
        let current = DesignActionTarget(sessionId: "s1", ref: "a.html")
        let earlier = DesignActionTarget(sessionId: "s1", ref: "a.html", version: "r1")
        XCTAssertTrue(current.samePage(as: DesignActionTarget(sessionId: "s1", ref: "a.html")))
        XCTAssertFalse(current.samePage(as: earlier), "an answer for the current file never lands on an earlier version")
        XCTAssertFalse(earlier.samePage(as: DesignActionTarget(sessionId: "s1", ref: "a.html", version: "r2")))
        XCTAssertTrue(earlier.samePage(as: DesignActionTarget(sessionId: "s1", ref: "a.html", version: "r1")))
    }

    func testSwitchingToAnEarlierVersionWritesThenEndsTheSelectionAndEdit() async throws {
        let client = CommentsClientFake()
        let (store, _) = shownStore(client: client)
        store.edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        store.edits.settle = .seconds(60)
        store.select.start()
        store.select.adopt(DesignPreviewPick(
            purpose: "edit",
            element: ["rect": ["x": 10, "y": 20, "width": 300, "height": 40], "viewport": ["width": 1280, "height": 800]],
            selector: "main > h1", label: "Heading", text: "Hello", style: [:]
        ))
        XCTAssertEqual(store.edits.mode, .editing)
        XCTAssertTrue(store.select.hasSelection)
        store.edits.draftText = "Hi"
        XCTAssertTrue(store.edits.hasChanges)

        let version = DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s")
        store.showVersion(version)
        XCTAssertNil(store.versions.shown, "the change is written before the switch")
        for _ in 0..<200 where store.versions.shownRunId == nil { await Task.yield() }
        XCTAssertEqual(client.edited.filter { !$0.preview }.map(\.edit), [.text(from: "Hello", to: "Hi", selector: "main > h1")])
        XCTAssertEqual(store.versions.shownRunId, "r1")
        XCTAssertEqual(store.edits.mode, .off, "Edit acts on the current file only")
        XCTAssertFalse(store.select.hasSelection)
        XCTAssertNotNil(store.actionLock())
    }

    func testAVersionWithoutAFileCannotBeShownAndNothingToLoseSwitchesAtOnce() async {
        let client = CommentsClientFake()
        let (store, page) = shownStore(client: client)
        defer { withExtendedLifetime(client) {} }
        store.showVersion(DesignPageVersion(runId: "r0", label: "created", startedAt: 1, snapshotPath: nil))
        XCTAssertNil(store.versions.shown)
        store.edits.setPage(sessionId: page.sessionId, ref: page.ref)
        await store.edits.startTweaks()
        XCTAssertEqual(store.edits.mode, .tweaking)
        store.showVersion(DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s"))
        XCTAssertEqual(store.versions.shownRunId, "r1")
        XCTAssertEqual(store.edits.mode, .off, "the page's colors and sizes end with the switch")
    }

    func testChangeFollowsThePickAndCommentsWriteAndEndTheSelection() throws {
        let (store, _) = shownStore(client: CommentsClientFake())
        store.edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        store.select.start()
        store.select.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
        XCTAssertTrue(store.changeShowsElement, "a pick shows its element without an opener")
        XCTAssertFalse(store.pagePanel.isOpen, "a pick does not open the panel by itself")
        store.showPanelTab(.change)
        XCTAssertTrue(store.changeShowsElement)
        XCTAssertTrue(store.select.hasSelection, "Change keeps the selection")
        XCTAssertTrue(store.showsPagePanel)
        store.edits.setStyle("color", "#FF0000")
        store.showPanelTab(.comments)
        XCTAssertEqual(store.pagePanel.tab, .comments)
        XCTAssertNil(store.select.picked)
        XCTAssertEqual(store.edits.mode, .off)
    }

    func testPresentWaitsWithAReasonInsteadOfDisappearing() {
        let (store, _) = shownStore(client: CommentsClientFake())
        XCTAssertNil(store.presentLock(connected: true))
        XCTAssertNotNil(store.presentLock(connected: false), "no connection: the row stays, with its reason")
        store.selectedPageId = nil
        XCTAssertNotNil(store.presentLock(connected: true), "no page to present")
        XCTAssertNotEqual(store.presentLock(connected: true), store.actionLock())
        store.selectedPageId = store.allPages.first?.id
        store.versions.show(DesignPageVersion(runId: "r1", label: "x", startedAt: 1, snapshotPath: "/s"))
        XCTAssertEqual(store.presentLock(connected: true), store.actionLock(), "an earlier version is the first reason")
    }

    func testRepeatedPinIdsKeepTheirFirstMarkerNumber() throws {
        let pins = DesignPins.decode(try json("""
        {"revision": 1, "comments": [
          {"id": "c1", "text": "a", "anchor": \(anchorJSON)},
          {"id": "c1", "text": "again", "anchor": \(anchorJSON)},
          {"id": "c2", "text": "b", "anchor": \(anchorJSON)}]}
        """))
        XCTAssertEqual(pins.markerNumbers, ["c1": 1, "c2": 3])
    }

    func testControlsStayLiveWhileAWriteRunsAndTheNextFlushTakesTheChange() async throws {
        let client = CommentsClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: "artifacts/a.html")
        edits.begin(DesignEditTarget(anchor: try XCTUnwrap(DesignPinAnchor.decode(try json(anchorJSON))), text: "Hello", style: [:]))
        edits.setStyle("color", "#000000")
        var release: CheckedContinuation<Void, Never>?
        client.writeGate = { await withCheckedContinuation { release = $0 } }
        let writing = Task { await edits.flush() }
        for _ in 0..<200 where release == nil { await Task.yield() }
        XCTAssertTrue(edits.isSaving)
        edits.setStyle("color", "#ffffff")
        XCTAssertEqual(edits.styleValue("color"), "#ffffff", "the control follows the user while the write runs")
        XCTAssertTrue(edits.hasChanges, "what changed meanwhile is pending again")
        release?.resume()
        await writing.value
        client.writeGate = nil
        await edits.flush()
        XCTAssertEqual(edits.mode, .editing)
        XCTAssertFalse(edits.hasChanges)
        XCTAssertEqual(client.edited.filter { !$0.preview }.map(\.edit), [
            .style(selector: "main > h1", props: ["color": "#000000"]),
            .style(selector: "main > h1", props: ["color": "#ffffff"])
        ])
    }

    func testAnExportRunsOnceAtATimeInTheShownDeviceViewAndCanBeCancelled() async throws {
        let client = CommentsClientFake()
        let (store, _) = shownStore(client: client)
        store.preview.setDevice("phone")
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).mp4")
        defer { try? FileManager.default.removeItem(at: out) }
        store.chooseSaveURL = { _ in
            for _ in 0..<10 { await Task.yield() }
            return out
        }
        store.export(.mp4)
        store.export(.mp4)
        XCTAssertTrue(store.isExporting)
        for _ in 0..<100 where store.isExporting { await Task.yield() }
        XCTAssertEqual(client.exported.count, 1, "a second click while the save panel is up starts nothing")
        XCTAssertEqual(client.exported.first?.device, "phone")
        XCTAssertEqual(try Data(contentsOf: out), Data("export".utf8))
        XCTAssertFalse(store.isExporting)

        store.chooseSaveURL = { _ in
            for _ in 0..<1000 { await Task.yield() }
            return out
        }
        store.export(.png)
        store.cancelExport()
        for _ in 0..<100 where store.isExporting { await Task.yield() }
        XCTAssertEqual(client.exported.count, 1, "cancelled before it asked the runtime")
        XCTAssertNil(store.previewError)
    }

    func testAFailedPageListIsReportedAndKeepsWhatWasListed() async {
        let client = CommentsClientFake()
        let (store, _) = shownStore(client: client)
        client.previewsFailure = "no listing"
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<40 where store.previewError == nil { await Task.yield() }
        XCTAssertEqual(store.previewError, "no listing")
        XCTAssertEqual(store.units.count, 1, "the pages already known stay")
    }

    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }
}

@MainActor
private final class CommentsClientFake: DesignTabClient {
    var answers: [DesignPinsUpdate] = []
    var failure: String?
    /// Runs while an update is on its way (the user moves on meanwhile).
    var beforeUpdate: (@MainActor () -> Void)?
    var previews: [DesignPreviewUnit] = []
    private(set) var clientMessageIds: [String] = []
    private(set) var baselines: [Double?] = []
    var staleEdit = false
    var editWrittenAt: Double = 6_000
    private(set) var exported: [(format: DesignExportFormat, device: String?)] = []
    var duringVersions: (@MainActor () -> Void)?
    var tokenPages: [[DesignToken]] = []
    private(set) var updates: [(baseRevision: Int, ops: [DesignPinOp])] = []

    func designPack() async throws -> DesignPack { .empty }
    func designProjectCover(projectId: String) async throws -> DesignCover? { nil }
    var previewsFailure: String?
    func designPreviews(sessionId: String) async throws -> [DesignPreviewUnit] {
        if let previewsFailure { throw DesignFailure(["error": previewsFailure], fallback: "") }
        return previews
    }
    private(set) var focused: [String] = []
    func focusDesignChat(sessionId: String) async throws { focused.append(sessionId) }
    private(set) var sent: [(pinIds: [String]?, chatSessionId: String?)] = []
    var sendAnswer: DesignPins = .empty
    var sendFailure: String?
    func importDesignSystem(path: String) async throws -> DesignSystemImportResult { DesignSystemImportResult(id: "") }
    private(set) var requested: [(kind: DesignActionKind, ref: String, sessionId: String)] = []
    func requestDesignAction(_ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?, view: DesignViewState, sessionId: String, clientMessageId: String, second: DesignSecondVersion?) async throws {
        requested.append((kind, ref, sessionId))
        clientMessageIds.append(clientMessageId)
    }
    func designCatalogPreview(kind: DesignCatalogPreviewKind, id: String, system: String?) async throws -> Data? { nil }
    func designBoard(sessionId: String, title: String) async throws -> DesignBoardInfo { throw APIError.decodingError }
    func designPageThumbnail(sessionId: String, ref: String, device: String?) async throws -> String? { nil }
    func setDesignPageBoardHidden(sessionId: String, ref: String, hidden: Bool) async throws {}
    func showHiddenDesignPages(sessionId: String) async throws {}
    var editFailure: String?
    var pageTokens: [DesignToken] = []
    /// Holds a write (not a preview) until the test lets it go.
    var writeGate: (@MainActor () async -> Void)?
    private(set) var edited: [(edit: DesignEditRequest, preview: Bool)] = []
    func listAlikeDesignElements(ref: String, selector: String, props: [String: String]?, previous: [String: String]?, sessionId: String) async throws -> DesignAlikeElements { DesignAlikeElements() }
    func editDesignPage(ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String) async throws -> DesignEditAnswer {
        edited.append((edit, preview))
        if !preview { await writeGate?() }
        if !preview { baselines.append(expectedModifiedAtMs) }
        if staleEdit && !preview { throw DesignFailure(["code": "stale", "error": "stale"], fallback: "") }
        if let editFailure { throw APIError.serverError(editFailure) }
        return preview ? DesignEditAnswer(css: "/* preview */") : DesignEditAnswer(modifiedAtMs: editWrittenAt)
    }
    func designPageTokens(sessionId: String, ref: String) async throws -> DesignPageTokens {
        DesignPageTokens(tokens: tokenPages.isEmpty ? pageTokens : tokenPages.removeFirst())
    }
    var pageVersions: [DesignPageVersion] = []
    private(set) var restored: [String] = []
    func designPageVersions(ref: String, sessionId: String) async throws -> [DesignPageVersion] {
        duringVersions?()
        return pageVersions
    }
    func restoreDesignPageVersion(ref: String, runId: String, sessionId: String) async throws { restored.append(runId) }
    func addBriefFile(projectId: String, path: String) async throws {}
    func designSystemPreview(id: String) async throws -> DesignSystemPreview? { nil }
    func addDesignSystemToLibrary(ref: String, sessionId: String) async throws -> String { "" }
    func prepareDesignHandoff(projectId: String, target: String) async throws -> DesignHandoff {
        DesignHandoff(dir: "", target: target, prompt: "", designs: 0)
    }
    func removeDesignSystem(id: String) async throws {}
    func renameDesignSystem(id: String, title: String) async throws -> String { title }
    func exportDesignArtifact(sessionId: String, ref: String, format: DesignExportFormat, duration: Int?, device: String?) async throws -> DesignExportFile {
        exported.append((format, device))
        return DesignExportFile(data: Data("export".utf8))
    }
    func admitDesignElementReference(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome {
        .rejected(code: nil, reason: "not in this test")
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
    ) async throws -> DesignPins {
        sent.append((pinIds, chatSessionId))
        // A real send takes a round trip: a second click lands meanwhile.
        for _ in 0..<5 { await Task.yield() }
        if let sendFailure { throw APIError.serverError(sendFailure) }
        return sendAnswer
    }

    func updateArtifactComments(
        sessionId: String, path: String, baseRevision: Int, ops: [DesignPinOp]
    ) async throws -> DesignPinsUpdate {
        updates.append((baseRevision, ops))
        beforeUpdate?()
        if let failure { throw APIError.serverError(failure) }
        return answers.isEmpty ? DesignPinsUpdate(pins: .empty, conflict: false) : answers.removeFirst()
    }
}

