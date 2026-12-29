import XCTest
@testable import Mokun

/// The Design preview's page tools on a chat page in the Canvas: pins over the
/// Design tab's own stores, Critique / Improve for a designed page, earlier
/// versions, and what a pick means (ask in chat or comment). An answer applies
/// only while the Canvas still shows the page it was started on.
@MainActor
final class ChatCanvasDesignTests: XCTestCase {
    private let page = DesignPreviewPage(
        sessionId: "s1", ref: "artifacts/landing/index.html", absolutePath: "/p/landing/index.html", title: nil, modifiedAt: 1
    )
    private let other = DesignPreviewPage(
        sessionId: "s1", ref: "artifacts/deck/index.html", absolutePath: "/p/deck/index.html", title: nil, modifiedAt: 1
    )

    private func tools(
        offersReview: Bool = true, drafting: Bool = false, offersEditing: Bool = false
    ) -> (design: ChatCanvasDesign, client: DesignClientFake, host: DesignPreviewHost) {
        let design = ChatCanvasDesign()
        let client = DesignClientFake()
        let host = DesignPreviewHost()
        design.client = client
        design.host = host
        design.show(page, drafting: drafting, offersReview: offersReview, offersEditing: offersEditing)
        return (design, client, host)
    }

    func testACodeMockupOffersPinsVersionsAndEditingButNoReview() async throws {
        let design = ChatCanvasDesign()
        design.client = DesignClientFake()
        let mockup = DesignPreviewPage(
            sessionId: "code-1", ref: "@fs/Users/dev/app/.mokun/mockups/home/index.html",
            absolutePath: "/Users/dev/app/.mokun/mockups/home/index.html", title: nil, modifiedAt: 1
        )
        // The kind's row: comment, edit, versions; no improve.
        design.show(mockup, drafting: false, offersReview: false, offersEditing: true)
        XCTAssertTrue(design.offersComments)
        XCTAssertTrue(design.offersEditing)
        XCTAssertFalse(design.offersReview)
        XCTAssertEqual(design.target?.ref, mockup.ref, "pins and versions address the route path")
        XCTAssertEqual(design.history.page?.ref, mockup.ref, "undo and redo are read for a mockup")
        XCTAssertEqual(design.edits.page?.ref, mockup.ref)
        XCTAssertNil(design.quickEditLock)
        design.toggle(.comment)
        XCTAssertTrue(design.isPicking, "comment mode works")
        // Another page, or none, leaves the mockup behind.
        design.show(page, drafting: false, offersReview: true)
        XCTAssertFalse(design.offersEditing, "a kind without edit has neither undo nor quick edit")
        XCTAssertNil(design.history.page)
        XCTAssertNil(design.edits.page)
    }

    func testAPageWhoseKindCannotBeEditedHasNoCardEditingOrQuickEdit() async throws {
        let (design, _, _) = tools()
        XCTAssertFalse(design.offersEditing)
        XCTAssertNil(design.quickEditLock)
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        let sent = await design.sendQuickEdit("bigger", pick: pick)
        XCTAssertFalse(sent)
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(pick)
        XCTAssertNil(design.select.picked, "the comment form alone, no card")
        XCTAssertNotNil(design.comments.pending)
    }

    func testAGestureOnThePageIsWritten() async throws {
        let (design, client, host) = tools(offersEditing: true)
        let gesture = DesignDirectEdit(edit: ["kind": "spacing", "selector": "#cta", "margin": ["top": "24px"]], selection: [])
        host.onDirectEdit?(gesture)
        for _ in 0..<100 where design.direct.isWriting { await Task.yield() }
        XCTAssertEqual(client.edited.map(\.edit), [.direct(gesture)])
        XCTAssertNil(design.shownError)
    }

    func testACommentToolPickOpensTheBarWithItsCommentOpen() throws {
        let (design, _, host) = tools(offersEditing: true)
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(pick)
        XCTAssertEqual(design.select.picked?.anchor.selector, "#cta")
        XCTAssertTrue(design.select.isCommenting, "the comment tool opens the comment")
        XCTAssertEqual(design.comments.pending?.selector, "#cta")
        XCTAssertEqual(design.edits.mode, .editing, "the bar edits beside the comment")
        XCTAssertEqual(host.selection, "#cta")
        XCTAssertNotNil(design.picked, "Escape and Ask in chat read the pick")
        design.select.endComment()
        XCTAssertEqual(design.edits.mode, .editing)
        XCTAssertNil(design.comments.pending)
    }

    func testAPlainPickOpensTheBarWithoutAComment() throws {
        let (design, _, _) = tools(offersEditing: true)
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.select.take(pick)
        XCTAssertFalse(design.select.isCommenting)
        XCTAssertEqual(design.edits.mode, .editing)
        XCTAssertNil(design.comments.pending)
    }

    func testTheCardClosingKeepsCommentModeOnAndEscapeEndsIt() throws {
        let (design, _, host) = tools(offersEditing: true)
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(pick)
        design.select.close()
        design.finishComment()
        XCTAssertTrue(design.isPicking, "the next click picks the next element")
        XCTAssertNil(host.selection)
        design.isPicking = false
        design.adopt(pick)
        design.endPicking()
        XCTAssertNil(design.select.picked)
        XCTAssertFalse(design.isPicking)
        XCTAssertEqual(design.edits.mode, .off)
    }

    func testAnEditNamesTheWriteTimeTheRuntimeRead() throws {
        let (design, _, _) = tools(offersEditing: true)
        design.pageWriteTime(4_242)
        XCTAssertEqual(design.edits.writeBaseline(), 4_242)
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(pick)
        XCTAssertEqual(design.edits.writeBaseline(), 4_242, "the open session keeps the page's baseline")
    }

    func testACommentPickBecomesAPendingPinAndOutlinesTheElement() throws {
        let (design, _, host) = tools()
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.toggle(.comment)
        XCTAssertTrue(design.isPicking)
        XCTAssertTrue(design.isCommenting)
        design.isPicking = false // the page view ends the mode with the pick
        design.adopt(pick)
        XCTAssertEqual(design.comments.pending?.selector, "#cta")
        XCTAssertEqual(host.selection, "#cta", "the page agent keeps the element outlined")
        XCTAssertNotNil(design.picked, "Ask in chat from the card needs the pick")
        XCTAssertTrue(design.isCommenting, "the open card keeps comment mode on")
    }

    func testAPickInAskModeIsNeverAComment() throws {
        let (design, _, host) = tools()
        design.toggle(.ask)
        XCTAssertFalse(design.isCommenting)
        design.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "comment")))
        XCTAssertNil(design.comments.pending)
        XCTAssertNil(host.selection)
    }

    func testCommentModeStaysOnUntilLeftAndAskModeDoesNot() throws {
        let (design, _, host) = tools()
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(pick)
        design.finishComment()
        XCTAssertNil(design.comments.pending, "the card is closed")
        XCTAssertNil(host.selection)
        XCTAssertTrue(design.isPicking, "the next click picks the next element")
        design.toggle(.comment)
        XCTAssertFalse(design.isPicking, "the same verb again leaves the mode")
        XCTAssertFalse(design.isCommenting)
        design.toggle(.ask)
        design.isPicking = false
        design.finishComment()
        XCTAssertFalse(design.isPicking, "a plain pick is one-shot")
    }

    func testAPickThePageRefusedExplainsAndKeepsPicking() {
        let (design, _, _) = tools()
        design.toggle(.comment)
        design.refuse(.shadow)
        XCTAssertEqual(design.shownError, DesignPreviewPickRefusal.shadow.message)
        XCTAssertTrue(design.isPicking)
        design.clearError()
        XCTAssertNil(design.shownError)
    }

    func testCommentsAndReviewWaitForTheFileAndAskOnlyForTheCurrentVersion() {
        let (writing, _, _) = tools(drafting: true)
        XCTAssertNotNil(writing.lock(), "the page is still being written")
        writing.toggle(.comment)
        XCTAssertFalse(writing.isPicking)
        writing.toggle(.ask)
        XCTAssertTrue(writing.isPicking, "asking about an element of the draft was never locked")

        let (design, client, _) = tools()
        XCTAssertNil(design.lock())
        XCTAssertNotNil(design.lock(running: true), "Mokun is working")
        design.request(.improve, running: true)
        XCTAssertTrue(client.requested.isEmpty)
    }

    func testReviewIsOfferedOnlyForADesignedChatPage() async {
        let (plain, plainClient, _) = tools(offersReview: false)
        plain.request(.improve, running: false)
        XCTAssertTrue(plainClient.requested.isEmpty)
        XCTAssertTrue(plain.offersComments, "pins do not need a design")

        let (design, client, _) = tools()
        design.request(.improve, running: false)
        await waitUntil { !client.requested.isEmpty }
        XCTAssertEqual(client.requested.first?.kind, .improve)
        XCTAssertEqual(client.requested.first?.ref, "artifacts/landing/index.html")
        XCTAssertEqual(client.requested.first?.sessionId, "s1")
        design.request(.improve, running: false)
        await waitUntil { client.requested.count == 2 }
        XCTAssertEqual(Set(client.requestIds).count, 2, "one id per user action")

        design.show(nil, drafting: false, offersReview: false)
        design.request(.improve, running: false)
        XCTAssertEqual(client.requested.count, 2, "no chat page, nothing to review")
        XCTAssertFalse(design.offersComments)
    }

    func testARequestFailureShowsOnlyWhileThePageIsStillShown() async {
        let (design, client, _) = tools()
        client.requestFailure = "The request could not be sent."
        design.request(.improve, running: false)
        await waitUntil { design.shownError != nil }
        XCTAssertEqual(design.shownError, "The request could not be sent.")

        design.clearError()
        let elsewhere = other
        client.requestGate = {
            // The reader moves to another page while the request is on its way.
            design.show(elsewhere, drafting: false, offersReview: true)
        }
        design.request(.improve, running: false)
        await waitUntil { client.requested.count == 2 }
        for _ in 0..<20 { await Task.yield() }
        XCTAssertNil(design.shownError, "the failure belongs to the page the user left")
    }

    func testAnotherPageEndsPickingAndClosesTheCard() throws {
        let (design, _, host) = tools()
        design.toggle(.comment)
        design.isPicking = false
        design.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
        design.panel = .history
        design.show(other, drafting: false, offersReview: true)
        XCTAssertNil(design.comments.pending)
        XCTAssertNil(design.panel)
        XCTAssertNil(host.selection)
        XCTAssertFalse(design.isPicking)
        XCTAssertFalse(design.isCommenting)

        design.panel = .comments
        design.show(other, drafting: false, offersReview: true)
        XCTAssertEqual(design.panel, .comments, "the same page keeps its panel")
    }

    func testAnEarlierVersionIsTheSamePageAddressedByRunAndEndsThePick() async throws {
        let (design, client, _) = tools()
        client.pageVersions = [
            DesignPageVersion(runId: "r1", label: "Bigger headline", startedAt: 1_000, snapshotPath: "/s/r1.html"),
            DesignPageVersion(runId: "r0", label: "First page", startedAt: 500, snapshotPath: nil)
        ]
        await design.versions.load()
        XCTAssertEqual(design.versions.versions.map(\.runId), ["r1", "r0"])
        XCTAssertNil(design.target?.version)

        design.toggle(.comment)
        XCTAssertTrue(design.isPicking)
        design.versions.show(design.versions.versions[1])
        XCTAssertNil(design.versions.shownRunId, "a version a run created has no earlier file to show")
        design.versions.show(design.versions.versions[0])
        XCTAssertEqual(design.target?.version, "r1", "the same route as the Design tab: &version=<runId>")
        XCTAssertFalse(design.target?.samePage(as: DesignActionTarget(sessionId: "s1", ref: page.ref)) ?? true)
        XCTAssertFalse(design.isPicking, "pins and review act on the current file")
        XCTAssertNotNil(design.lock())
        design.toggle(.comment)
        design.toggle(.ask)
        XCTAssertFalse(design.isPicking, "nothing is picked on an old version")

        design.versions.showCurrent()
        XCTAssertNil(design.lock())

        design.versions.show(design.versions.versions[0])
        design.show(
            DesignPreviewPage(sessionId: "s1", ref: page.ref, absolutePath: page.absolutePath, title: nil, modifiedAt: 2),
            drafting: false, offersReview: true
        )
        XCTAssertNil(design.versions.shownRunId, "a write of the page brings the Canvas back to the current file")
    }

    func testPinsAreReadForTheShownPageAndSentIntoTheChatOnScreen() async throws {
        let (design, client, _) = tools()
        client.pinsListing = DesignPins(
            revision: 3, pins: [],
            send: DesignPinSend(ids: ["c1"])
        )
        await waitUntil { !client.listedPins.isEmpty }
        XCTAssertEqual(client.listedPins.first?.path, "artifacts/landing/index.html")
        XCTAssertEqual(client.listedPins.first?.sessionId, "s1")

        await waitUntil { design.comments.pins.send != nil }
        // The comments panel's "Hand … to Mokun" footer: the chat on screen owns the page.
        await design.comments.send(chatSessionId: nil)
        XCTAssertEqual(client.sent.count, 1)
        XCTAssertNil(client.sent.first?.pinIds, "Send all names no pins")
        XCTAssertNil(client.sent.first?.chatSessionId, "the chat on screen owns the page; nothing to bring up")
        XCTAssertTrue(client.focused.isEmpty)
        XCTAssertTrue(client.pinUpdates.isEmpty, "the runtime marks the pins sent, not the client")
    }

    func testADraftHasNoPinsYetAndTheirWritesFollowTheFile() async {
        let (design, client, _) = tools(drafting: true)
        for _ in 0..<10 { await Task.yield() }
        XCTAssertTrue(client.listedPins.isEmpty, "a draft is no page yet")
        design.show(page, drafting: false, offersReview: true)
        await waitUntil { !client.listedPins.isEmpty }
        XCTAssertEqual(client.listedPins.count, 1)
    }

    func testTheElementToolWaitsForThePageKindInsteadOfShowingOneThatChanges() {
        XCTAssertEqual(ChatCanvasDesign.elementTool(kind: nil, offersComments: false), .waiting)
        XCTAssertEqual(ChatCanvasDesign.elementTool(kind: nil, offersComments: true), .waiting)
        XCTAssertEqual(ChatCanvasDesign.elementTool(kind: .chatPage, offersComments: true), .comment)
        XCTAssertEqual(ChatCanvasDesign.elementTool(kind: .repoPage, offersComments: false), .select)
    }

    func testCommentModeListsThePagesCommentsAndLeavingItClosesTheList() {
        let (design, _, _) = tools()
        design.toggle(.comment)
        XCTAssertEqual(design.panel, .comments, "the toggle is the one control: the list shows with the mode")
        design.toggle(.comment)
        XCTAssertFalse(design.isPicking)
        XCTAssertNil(design.panel)
        design.toggle(.ask)
        XCTAssertNil(design.panel, "Select lists no comments")
    }

    func testEndingCommentModeKeepsAnotherPanelOpen() {
        let (design, _, _) = tools()
        design.panel = .history
        design.endPicking()
        XCTAssertEqual(design.panel, .history)
    }

    func testTheDesignPanelsToggleAndTheCommentCardWinsOverThem() throws {
        let (design, _, _) = tools()
        design.togglePanel(.comments)
        XCTAssertEqual(design.panel, .comments)
        design.togglePanel(.history)
        XCTAssertEqual(design.panel, .history)
        design.togglePanel(.history)
        XCTAssertNil(design.panel)
    }
}
