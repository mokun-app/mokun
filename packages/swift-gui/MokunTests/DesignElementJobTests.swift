import XCTest
@testable import Mokun

/// Mokun at work on an element: the job states a sentence goes through, what the tag says, cancelling the one
/// request, a handed-over turn, and how the History rows word who changed what.
@MainActor
final class DesignElementJobTests: XCTestCase {
    private func subject(_ selector: String = "#hero", name: String = "Welcome") -> DesignJobSubject {
        DesignJobSubject(
            selectors: [selector], name: name, rect: DesignPreviewRect(x: 10, y: 100, width: 200, height: 40),
            scroll: CGPoint(x: 0, y: 50)
        )
    }

    private func job(_ id: String, _ selector: String = "#hero") -> DesignElementJob {
        DesignElementJob(id: id, subject: subject(selector))
    }

    // MARK: States

    func testASentenceRunsThenTurnsIntoAChangedTagWithItsRun() {
        var jobs = DesignElementJobs()
        jobs.start(job("a"))
        XCTAssertTrue(jobs.hasRunning)
        XCTAssertEqual(jobs.job(covering: "#hero")?.tag, .working(name: "Welcome"))

        jobs.applied("a", runId: "run-7")

        XCTAssertFalse(jobs.hasRunning)
        XCTAssertEqual(jobs.job(covering: "#hero")?.tag, .changed(runId: "run-7"))
    }

    func testARuntimeThatNamesNoRunLeavesNoTagToUndo() {
        var jobs = DesignElementJobs()
        jobs.start(job("a"))
        jobs.applied("a", runId: nil)
        XCTAssertTrue(jobs.all.isEmpty)
    }

    func testTheChangedTagStaysUntilTheNextClickAndAnotherSentenceReplacesIt() {
        var jobs = DesignElementJobs()
        jobs.start(job("a"))
        jobs.applied("a", runId: "run-1")
        jobs.start(job("b", "#lede"))
        XCTAssertEqual(jobs.all.count, 2, "the user may send another sentence for another element meanwhile")

        jobs.start(job("c"))
        XCTAssertNil(jobs.job(id: "a"), "a newer sentence on the same element replaces its earlier tag")

        jobs.applied("c", runId: "run-2")
        jobs.dismissChanged()
        XCTAssertEqual(jobs.all.map(\.id), ["b"], "only the running one stays")
    }

    func testARefusedOrCancelledRequestBringsTheBarBack() {
        var jobs = DesignElementJobs()
        jobs.start(job("a"))
        jobs.finishIfRunning("a")
        XCTAssertNil(jobs.job(covering: "#hero"))

        jobs.start(job("b"))
        jobs.applied("b", runId: "run-1")
        jobs.finishIfRunning("b")
        XCTAssertNotNil(jobs.job(id: "b"), "a written change keeps its tag")
    }

    func testASentenceThatWentOnAsATurnKeepsAWorkingTagUntilTheTurnEnds() {
        var jobs = DesignElementJobs()
        jobs.start(job("a"))
        jobs.handedToChat("a")
        XCTAssertEqual(jobs.job(id: "a")?.phase, .turn)
        XCTAssertEqual(jobs.job(id: "a")?.tag, .working(name: "Welcome"))
        XCTAssertFalse(jobs.hasRunning, "no request is open any more")

        jobs.turnEnded()
        XCTAssertTrue(jobs.all.isEmpty, "a turn leaves no Changed-by-Mokun tag; History shows what it did")
    }

    func testATurnWatchEndsOnlyAfterTheTurnBegan() {
        var watch = DesignTurnWatch()
        XCTAssertFalse(watch.observe(false), "nothing armed")
        watch.arm(chatRunning: false)
        XCTAssertFalse(watch.observe(false), "the turn has not begun yet")
        XCTAssertFalse(watch.observe(true))
        XCTAssertTrue(watch.observe(false))
        XCTAssertFalse(watch.observe(false), "it ends once")

        watch.arm(chatRunning: true)
        XCTAssertTrue(watch.observe(false), "a turn that already runs when the answer arrives")
    }

    // MARK: Tag content

    func testTheTagNamesTheElementAndTheChangedTagOffersTwoWays() {
        XCTAssertEqual(DesignElementTag.working(name: "Welcome").text, String(localized: "Mokun is changing \("Welcome")…"))
        XCTAssertEqual(DesignElementTag.changed(runId: "r").text, String(localized: "Changed by Mokun"))
    }

    func testASubjectComesFromThePickAndACollectionHasNoBoxOfItsOwn() throws {
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
        let one = DesignJobSubject(pick: pick, scroll: CGPoint(x: 0, y: 12))
        XCTAssertEqual(one.selectors, [pick.selector])
        XCTAssertNotNil(one.rect)
        XCTAssertEqual(one.scroll.y, 12)

        var many = pick
        many.elements = [pick.element, pick.element, pick.element]
        let collected = DesignJobSubject(pick: many, scroll: .zero)
        XCTAssertNil(collected.rect)
        XCTAssertEqual(collected.name, String(localized: "\(3) elements"))
    }

    func testAnUnselectedElementsTagFollowsThePagesScroll() {
        let tagged = job("a")
        let still = tagged.rect(scrolledTo: CGPoint(x: 0, y: 50))
        XCTAssertEqual(still?.y, 100)
        let scrolled = tagged.rect(scrolledTo: CGPoint(x: 0, y: 80))
        XCTAssertEqual(scrolled?.y, 70, "the page scrolled 30 px further, the element rose with it")
    }

    // MARK: The request

    func testCancelAbortsTheOneRequestWritesNothingAndKeepsTheSentence() async {
        let client = SuspendedQuickEditClient()
        let quick = DesignQuickEditStore()
        quick.client = client
        var written = 0
        quick.onApplied = { _ in written += 1 }
        let target = DesignActionTarget(sessionId: "s1", ref: "artifacts/a/index.html")

        let sending = Task {
            await quick.send("bolder", elements: [["tag": "h1"]], target: target, view: DesignViewState(), surface: "design", subject: subject())
        }
        await client.waitUntilAsked()
        let id = try? XCTUnwrap(quick.jobs.all.first?.id)
        XCTAssertTrue(quick.isSending)

        quick.cancel(id ?? "")
        let sent = await sending.value

        XCTAssertFalse(sent)
        XCTAssertTrue(client.wasCancelled, "the request itself was aborted")
        XCTAssertEqual(written, 0)
        XCTAssertNil(quick.error, "a cancel is not a failure")
        XCTAssertTrue(quick.jobs.all.isEmpty)
        XCTAssertEqual(quick.takeKeptSentence(for: "#hero"), "bolder")
        XCTAssertNil(quick.takeKeptSentence(for: "#hero"), "taken once")
    }

    func testAnAppliedChangeBecomesTheChangedTagAndNeedsNoConfirmationLine() async {
        let client = HistoryClientFake()
        client.quickAnswer = .applied(edits: 1, modifiedAtMs: 9_000, runId: "run-9")
        let quick = DesignQuickEditStore()
        quick.client = client

        let sent = await quick.send(
            "bolder", elements: [["tag": "h1"]], target: DesignActionTarget(sessionId: "s1", ref: "a.html"),
            view: DesignViewState(), surface: "design", subject: subject()
        )

        XCTAssertTrue(sent)
        XCTAssertEqual(quick.jobs.job(covering: "#hero")?.tag, .changed(runId: "run-9"))
        XCTAssertNil(quick.notice, "the tag confirms it")
        quick.dismissChanged()
        XCTAssertTrue(quick.jobs.all.isEmpty)
    }

    func testASentenceTheLaneHandedOverKeepsItsTagUntilTheChatsTurnEnds() async {
        let client = HistoryClientFake()
        client.quickAnswer = .sentToChat
        let quick = DesignQuickEditStore()
        quick.client = client
        quick.turnRunning(true)

        let sent = await quick.send(
            "more air", elements: [["tag": "p"]], target: DesignActionTarget(sessionId: "s1", ref: "a.html"),
            view: DesignViewState(), surface: "design", subject: subject()
        )

        XCTAssertTrue(sent)
        XCTAssertEqual(quick.jobs.job(covering: "#hero")?.phase, .turn)
        XCTAssertEqual(quick.notice?.text, String(localized: "Sent to the chat — Mokun makes the change there"), "the existing notice stays")
        quick.turnRunning(false)
        XCTAssertTrue(quick.jobs.all.isEmpty)
    }

    func testAFailedRequestRestoresTheBarWithTheReasonAndTheSentence() async {
        let client = HistoryClientFake()
        client.quickFailure = "That page is not in this chat."
        let quick = DesignQuickEditStore()
        quick.client = client

        let sent = await quick.send(
            "bolder", elements: [["tag": "h1"]], target: DesignActionTarget(sessionId: "s1", ref: "a.html"),
            view: DesignViewState(), surface: "design", subject: subject()
        )

        XCTAssertFalse(sent)
        XCTAssertTrue(quick.jobs.all.isEmpty)
        XCTAssertEqual(quick.error, "That page is not in this chat.")
        XCTAssertEqual(quick.takeKeptSentence(for: "#hero"), "bolder")
    }

    func testTwoSentencesRunSideBySide() async {
        let client = SuspendedQuickEditClient()
        let quick = DesignQuickEditStore()
        quick.client = client
        let target = DesignActionTarget(sessionId: "s1", ref: "a.html")
        let first = Task {
            await quick.send("a", elements: [["tag": "h1"]], target: target, view: DesignViewState(), surface: "design", subject: subject("#hero"))
        }
        let second = Task {
            await quick.send("b", elements: [["tag": "p"]], target: target, view: DesignViewState(), surface: "design", subject: subject("#lede"))
        }
        await client.waitUntilAsked(count: 2)
        XCTAssertEqual(quick.jobs.all.count, 2)
        for job in quick.jobs.all { quick.cancel(job.id) }
        _ = await (first.value, second.value)
        XCTAssertTrue(quick.jobs.all.isEmpty)
    }

    func testTheRuntimeNamesTheRunThatWroteIt() {
        let applied = DesignQuickEditOutcome.decode(["success": true, "fellBack": false, "edits": 2, "modifiedAtMs": 5, "runId": "run-3"])
        XCTAssertEqual(applied, .applied(edits: 2, modifiedAtMs: 5, runId: "run-3"))
        let older = DesignQuickEditOutcome.decode(["success": true, "fellBack": false, "edits": 1])
        XCTAssertEqual(older, .applied(edits: 1, modifiedAtMs: nil, runId: nil))
        XCTAssertEqual(DesignQuickEditOutcome.decode(["success": true, "fellBack": true, "reason": "stale"]), .sentToChat)
    }

    func testUndoOnTheChangedTagNamesTheRunAndAStaleAnswerShowsInline() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [DesignPageChange(id: "run-9", source: "model", kind: "run", label: "Bolder", startedAt: 1)])
        let history = DesignPageHistoryStore()
        history.client = client
        history.setTarget(sessionId: "s1", ref: "a.html", modifiedAt: 1)
        await history.load()

        client.stepFailure = "The page changed since."
        await history.perform(.undo, expecting: "run-9")

        XCTAssertEqual(client.steps.map(\.expectedId), ["run-9"])
        XCTAssertEqual(history.error, "The page changed since.", "the refusal shows in the existing inline error place")
    }

    // MARK: History rows

    func testAHistoryRowLeadsWithWhoAndWhat() {
        func version(by: String?, kind: String?) -> DesignPageVersion {
            DesignPageVersion(runId: "r", label: "Make it bigger", startedAt: 0, snapshotPath: "/s", by: by, kind: kind)
        }
        XCTAssertEqual(version(by: "mokun", kind: "run").title, String(localized: "Mokun · \("Make it bigger")"))
        XCTAssertEqual(version(by: "user", kind: "tweak").title, String(localized: "You · \(DesignPageVersion.what(kind: "tweak", label: "x"))"))
        XCTAssertEqual(version(by: "user", kind: "restore").title, String(localized: "You · \(String(localized: "Restored a version"))"))
        XCTAssertEqual(version(by: "user", kind: "edit").title, String(localized: "You · \(DesignPageVersion.what(kind: "edit", label: "x"))"))
        XCTAssertEqual(DesignPageVersion.what(kind: "copy", label: "x") == "x", false)
        XCTAssertEqual(DesignPageVersion.what(kind: "future", label: "A fixed label"), "A fixed label", "an unknown kind keeps the label")
        XCTAssertEqual(version(by: nil, kind: nil).title, String(localized: "Before: \("Make it bigger")"), "an older runtime: today's row")
    }

    func testTheVersionListDecodesByAndKindTolerantly() {
        let list = DesignPageVersion.decodeList([
            "versions": [
                ["runId": "r2", "label": "Bolder", "startedAt": 2, "snapshotPath": "/s2", "by": "mokun", "kind": "run"],
                ["runId": "r1", "label": "Edit", "startedAt": 1, "snapshotPath": "/s1"],
            ]
        ])
        XCTAssertEqual(list.map(\.by), ["mokun", nil])
        XCTAssertEqual(list.map(\.kind), ["run", nil])
    }

    // MARK: Notes

    func testASentNoteReadsMokunIsWorkingOnItWhileItsTurnRuns() {
        let anchor = DesignPinAnchor(selector: "h1", label: "h1", rect: DesignPreviewRect(x: 0, y: 0, width: 1, height: 1), viewportWidth: 1, viewportHeight: 1)
        let pin = DesignPin(id: "p", anchor: anchor, text: "t", author: "user", resolved: false, sentAt: "2026-11-18", detached: false)
        XCTAssertEqual(DesignPinStatus(pin), .sent)
        XCTAssertEqual(DesignPinStatus(pin, working: true), .working)
        XCTAssertEqual(DesignPinStatus(pin, working: true).label, String(localized: "Mokun is working on this"))
        let note = DesignPin(id: "n", anchor: anchor, text: "t", author: "user", resolved: false, sentAt: nil, detached: false)
        XCTAssertEqual(DesignPinStatus(note, working: true), .note, "an unsent note is not being worked on")
    }
}

/// A client whose quick edit never answers until it is cancelled.
@MainActor
final class SuspendedQuickEditClient: DesignRefineClient {
    private(set) var asked = 0
    private(set) var wasCancelled = false

    func editDesignPage(
        ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String
    ) async throws -> DesignEditAnswer {
        DesignEditAnswer()
    }

    func requestQuickEdit(_ request: DesignQuickEditRequest) async throws -> DesignQuickEditOutcome {
        asked += 1
        do {
            try await Task.sleep(for: .seconds(60))
        } catch {
            wasCancelled = true
            throw error
        }
        return .sentToChat
    }

    func waitUntilAsked(count: Int = 1) async {
        for _ in 0..<500 where asked < count { await Task.yield() }
    }
}
