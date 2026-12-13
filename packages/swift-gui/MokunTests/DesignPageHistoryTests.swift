import XCTest
@testable import Mokun

/// Undo / redo of a design page and the quick edit of a selection
/// (docs/tracker/Design-Everywhere-Plan.md, P18). The Design tab and the chat Canvas share the
/// stores under test; the runtime answers are the wire shapes of `designPageHistory`,
/// `undoDesignPage` and `requestDesignAction` kind `quickEdit`.
@MainActor
final class DesignPageHistoryTests: XCTestCase {
    private func change(_ id: String, _ label: String = "Warmer palette", source: String = "model") -> DesignPageChange {
        DesignPageChange(id: id, source: source, kind: "run", label: label, startedAt: 1_000)
    }

    private func store(
        _ client: HistoryClientFake, page: String = "artifacts/landing/index.html", modifiedAt: Double = 1
    ) async -> DesignPageHistoryStore {
        let history = DesignPageHistoryStore()
        history.client = client
        history.setTarget(sessionId: "s1", ref: page, modifiedAt: modifiedAt)
        await settle()
        return history
    }

    // MARK: Wire

    func testTheHistoryAnswerKeepsBothListsNewestFirstAndTheFlags() {
        let history = DesignPageHistory.decode([
            "success": true,
            "changes": [
                ["id": "r2", "source": "user", "kind": "edit", "label": "Edit in the Design tab", "startedAt": 2_000],
                ["id": "r1", "source": "model", "kind": "run", "label": "Warmer palette", "startedAt": 1_000]
            ],
            "redo": [["id": "r3", "source": "model", "kind": "run", "label": "Bigger hero", "startedAt": 3_000]],
            "busy": true,
            "intact": false
        ])
        XCTAssertEqual(history.changes.map(\.id), ["r2", "r1"])
        XCTAssertEqual(history.changes.first?.source, "user")
        XCTAssertEqual(history.redo.map(\.label), ["Bigger hero"])
        XCTAssertTrue(history.busy)
        XCTAssertFalse(history.intact)
        XCTAssertEqual(DesignPageHistory.decode(nil), DesignPageHistory(), "a missing answer is no history, not a failure")
        XCTAssertTrue(DesignPageHistory.decode(["changes": [["label": "no id"]]]).changes.isEmpty, "a change without an id is dropped")
    }

    func testAStepAnswerCarriesTheChangeAndThePagesNewWriteTime() {
        let answer = DesignPageStepAnswer.decode([
            "success": true, "modifiedAtMs": 4_200,
            "change": ["id": "r2", "source": "user", "kind": "tweak", "label": "Tweak", "startedAt": 2_000]
        ])
        XCTAssertEqual(answer.change?.id, "r2")
        XCTAssertEqual(answer.modifiedAtMs, 4_200)
    }

    func testATakeOverPreviewKeepsTheSidesAndTheExactCounts() {
        let preview = TakeOverPreview.decode([
            "success": true,
            "changes": [
                ["id": "body[0]/p[1]", "side": "theirs", "action": "changed", "tag": "p", "text": "Tomatoes"],
                ["id": "body[0]/button[0]", "side": "both", "action": "changed", "tag": "button"],
                ["id": "body[0]/h1[0]@removed", "side": "ours", "action": "removed", "tag": "h1"]
            ],
            "counts": ["theirs": 1, "ours": 1, "both": 1],
            "modifiedAtMs": 1_234,
            "twoWay": true
        ])
        XCTAssertEqual(preview?.changes.map(\.side), [.theirs, .both, .ours])
        XCTAssertEqual(preview?.changes.first?.text, "Tomatoes")
        XCTAssertNil(preview?.changes[1].text)
        XCTAssertEqual(preview?.both, 1)
        XCTAssertEqual(preview?.hasConflicts, true)
        XCTAssertEqual(preview?.twoWay, true)
        XCTAssertEqual(preview?.modifiedAtMs, 1_234)
    }

    func testATakeOverPreviewReadsASideItDoesNotKnowAsAConflictAndSkipsChangesWithoutAnId() {
        let preview = TakeOverPreview.decode([
            "success": true,
            "changes": [["id": "x", "side": "newer", "action": "morphed", "tag": "p"], ["side": "theirs"]]
        ])
        XCTAssertEqual(preview?.changes.count, 1)
        XCTAssertEqual(preview?.changes.first?.side, .both)
        XCTAssertEqual(preview?.changes.first?.action, .changed)
        XCTAssertEqual(preview?.both, 1)
        XCTAssertNil(TakeOverPreview.decode(["success": false, "code": "not_a_copy"]))
    }

    func testATakeOverAnswerSaysWhetherThePageWasWrittenAndTheVariant() {
        XCTAssertEqual(
            TakeOverAnswer.decode(["success": true, "written": true, "modifiedAtMs": 9, "variantRef": "artifacts/a/b-update.html"]),
            TakeOverAnswer(written: true, modifiedAtMs: 9, variantRef: "artifacts/a/b-update.html")
        )
        XCTAssertEqual(TakeOverAnswer.decode(["success": true, "written": false])?.written, false)
        XCTAssertEqual(TakeOverAnswer.decode(["success": true])?.written, true)
        XCTAssertNil(TakeOverAnswer.decode(["success": false, "code": "stale"]))
    }

    func testAQuickEditAnswerIsAppliedUnlessTheLaneFellBack() {
        XCTAssertEqual(
            DesignQuickEditOutcome.decode(["success": true, "fellBack": false, "edits": 2, "modifiedAtMs": 9_000]),
            .applied(edits: 2, modifiedAtMs: 9_000)
        )
        XCTAssertEqual(
            DesignQuickEditOutcome.decode(["success": true, "fellBack": true, "reason": "turn_running", "queued": true]),
            .sentToChat
        )
        XCTAssertEqual(DesignQuickEditOutcome.decode(["success": true]), .sentToChat, "an answer without edits changed nothing here")
    }

    // MARK: Steps

    func testAStepWaitsAndSaysWhyWhenThereIsNothingTheChatRunsOrTheHistoryWasLeft() async {
        let client = HistoryClientFake()
        let empty = await store(client)
        XCTAssertEqual(empty.lock(.undo), String(localized: "Nothing to undo"))
        XCTAssertEqual(empty.lock(.redo), String(localized: "Nothing to redo"))

        client.history = DesignPageHistory(changes: [change("r1")], redo: [], busy: true, intact: true)
        let busy = await store(client)
        XCTAssertEqual(busy.lock(.undo), DesignActionGate.reason(viewingEarlier: false, running: true))
        XCTAssertEqual(busy.lock(.redo), String(localized: "Nothing to redo"))

        client.history = DesignPageHistory(changes: [change("r1")], redo: [change("r0")], busy: false, intact: false)
        let outside = await store(client)
        XCTAssertNotNil(outside.lock(.undo))
        XCTAssertNotNil(outside.lock(.redo))

        client.history = DesignPageHistory(changes: [change("r1")], redo: [change("r0")])
        let ready = await store(client)
        XCTAssertNil(ready.lock(.undo))
        XCTAssertNil(ready.lock(.redo))
        XCTAssertTrue(ready.canStep(.undo))
    }

    func testTheOwnersReasonComesFirst() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [change("r1")])
        let history = await store(client)
        history.externalLock = { "Back to the current version first" }
        XCTAssertEqual(history.lock(.undo), "Back to the current version first")
        XCTAssertFalse(history.canStep(.undo))
    }

    func testUndoNamesTheChangeItTakesAndTheOwnerLearnsOfTheWriteBeforeTheHistoryIsReadAgain() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [change("r2", "Bigger hero"), change("r1")])
        client.stepAnswer = DesignPageStepAnswer(change: change("r2", "Bigger hero"), modifiedAtMs: 7_000)
        let history = await store(client)
        var told: [(DesignHistoryStep, DesignPageStepAnswer)] = []
        history.onStepped = { told.append(($0, $1)) }
        let readsBefore = client.historyReads

        // The runtime's history after the step.
        client.afterStep = DesignPageHistory(changes: [change("r1")], redo: [change("r2", "Bigger hero")])
        await history.perform(.undo)

        XCTAssertEqual(client.steps.map { $0.step }, [.undo])
        XCTAssertEqual(client.steps.first?.expectedId, "r2", "the change the client shows as next")
        XCTAssertEqual(client.steps.first?.sessionId, "s1")
        XCTAssertEqual(told.map { $0.0 }, [.undo])
        XCTAssertEqual(told.first?.1.modifiedAtMs, 7_000)
        XCTAssertGreaterThan(client.historyReads, readsBefore, "the history is read again after a step")
        XCTAssertEqual(history.nextUndo?.id, "r1")
        XCTAssertEqual(history.nextRedo?.id, "r2")
        XCTAssertNil(history.error)
        XCTAssertEqual(history.detail(.redo), String(localized: "Brings back: Bigger hero"))
    }

    func testARefusedStepShowsTheRuntimesWordsNeverTellsTheOwnerAndReadsTheHistoryAgain() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [change("r1")])
        client.stepFailure = "Mokun is working on this page right now."
        let history = await store(client)
        var told = 0
        history.onStepped = { _, _ in told += 1 }
        let readsBefore = client.historyReads

        await history.perform(.undo)

        XCTAssertEqual(told, 0)
        XCTAssertEqual(history.error, "Mokun is working on this page right now.")
        XCTAssertGreaterThan(client.historyReads, readsBefore)
        XCTAssertFalse(history.isStepping)
    }

    func testAStepThatCannotRunSendsNothing() async {
        let client = HistoryClientFake()
        let history = await store(client)
        await history.perform(.undo)
        XCTAssertTrue(client.steps.isEmpty)
    }

    func testAnotherPageStartsAnEmptyHistoryAndAWriteOfTheSamePageReadsItAgain() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [change("r1")])
        let history = await store(client, modifiedAt: 1)
        XCTAssertNotNil(history.nextUndo)
        let reads = client.historyReads

        history.setTarget(sessionId: "s1", ref: "artifacts/landing/index.html", modifiedAt: 1)
        await settle()
        XCTAssertEqual(client.historyReads, reads, "nothing moved, nothing read")

        history.setTarget(sessionId: "s1", ref: "artifacts/landing/index.html", modifiedAt: 2)
        await settle()
        XCTAssertGreaterThan(client.historyReads, reads, "a write of the page reads it again")
        XCTAssertNotNil(history.nextUndo, "the same page keeps what it shows meanwhile")

        client.history = DesignPageHistory()
        history.setTarget(sessionId: "s1", ref: "artifacts/pricing/index.html", modifiedAt: 1)
        XCTAssertNil(history.nextUndo, "another page shows nothing of the last one's")
        XCTAssertFalse(history.hasLoaded)
        history.setTarget(sessionId: nil, ref: nil, modifiedAt: nil)
        XCTAssertNil(history.page)
    }

    func testAHistoryThatCannotBeReadLeavesTheStepsUnavailableWithoutAnError() async {
        let client = HistoryClientFake()
        client.history = DesignPageHistory(changes: [change("r1")])
        let history = await store(client)
        client.historyFailure = "boom"
        await history.load()
        XCTAssertNil(history.nextUndo)
        XCTAssertNil(history.error, "reading it is not the user's to fix")
        XCTAssertTrue(history.hasLoaded)
    }

    // MARK: Quick edit

    private func target() -> DesignActionTarget {
        DesignActionTarget(sessionId: "s1", ref: "artifacts/landing/index.html")
    }

    private func elements() -> [[String: Any]] {
        [["tag": "h1", "selector": "#hero"], ["tag": "p", "selector": "#lede"]]
    }

    func testAQuickEditThatAppliedLoadsThePageAndOffersUndoWhileItsChangeIsTheNewest() async {
        let client = HistoryClientFake()
        client.quickAnswer = .applied(edits: 2, modifiedAtMs: 8_000)
        let history = await store(client)
        // The history the runtime holds once the lane wrote the change.
        client.history = DesignPageHistory(changes: [change("q1", "Quick edit: bolder", source: "model")])
        let quick = DesignQuickEditStore()
        quick.client = client
        quick.history = history
        var written: [Double?] = []
        quick.onApplied = { written.append($0) }

        let sent = await quick.send(
            "  make it bolder ", elements: elements(), target: target(),
            view: DesignViewState(version: nil, slide: nil, motion: nil, device: nil), surface: "design"
        )

        XCTAssertTrue(sent)
        XCTAssertEqual(written, [8_000])
        XCTAssertEqual(client.quickRequests.count, 1)
        let request = client.quickRequests[0]
        XCTAssertEqual(request.message, "make it bolder", "the sentence is trimmed")
        XCTAssertEqual(request.surface, "design")
        XCTAssertEqual(request.ref, "artifacts/landing/index.html")
        XCTAssertEqual(request.sessionId, "s1")
        XCTAssertEqual(request.elements.count, 2)
        XCTAssertFalse(request.clientMessageId.isEmpty)
        XCTAssertEqual(quick.outcome, .applied(changeId: "q1"))
        XCTAssertEqual(quick.notice?.text, String(localized: "Quick edit applied"))
        XCTAssertEqual(quick.notice?.undoChangeId, "q1")

        // Another change on top: the confirmation no longer offers Undo for the quick edit.
        client.history = DesignPageHistory(changes: [change("r9"), change("q1")])
        await history.load()
        XCTAssertNil(quick.notice?.undoChangeId)
    }

    func testAQuickEditTheLaneDidNotApplyWasAlreadySentToTheChatAndIsNeverSentAgain() async {
        let client = HistoryClientFake()
        client.quickAnswer = .sentToChat
        let quick = DesignQuickEditStore()
        quick.client = client
        var written = 0
        quick.onApplied = { _ in written += 1 }

        let sent = await quick.send(
            "more air", elements: elements(), target: target(), view: DesignViewState(), surface: "canvas"
        )

        XCTAssertTrue(sent)
        XCTAssertEqual(written, 0, "nothing was written")
        XCTAssertEqual(client.quickRequests.count, 1, "the client does not send the request a second time")
        XCTAssertEqual(client.quickRequests.first?.surface, "canvas")
        XCTAssertEqual(quick.outcome, .sentToChat)
        XCTAssertNil(quick.notice?.undoChangeId)
    }

    func testAFailedQuickEditKeepsTheInputAndShowsTheRuntimesReason() async {
        let client = HistoryClientFake()
        client.quickFailure = "That page is not in this chat."
        let quick = DesignQuickEditStore()
        quick.client = client

        let sent = await quick.send("bolder", elements: elements(), target: target(), view: DesignViewState(), surface: "design")

        XCTAssertFalse(sent, "the caller keeps its sentence")
        XCTAssertEqual(quick.error, "That page is not in this chat.")
        XCTAssertNil(quick.outcome)
        XCTAssertFalse(quick.isSending)
    }

    func testAQuickEditNeedsASentenceAndASelectionAndBringsTheChatUpFirst() async {
        let client = HistoryClientFake()
        client.quickAnswer = .sentToChat
        let quick = DesignQuickEditStore()
        quick.client = client
        let blank = await quick.send("   ", elements: elements(), target: target(), view: DesignViewState(), surface: "design")
        let none = await quick.send("bolder", elements: [], target: target(), view: DesignViewState(), surface: "design")
        XCTAssertFalse(blank)
        XCTAssertFalse(none)
        XCTAssertTrue(client.quickRequests.isEmpty)

        var order: [String] = []
        client.onQuick = { order.append("request") }
        _ = await quick.send("bolder", elements: elements(), target: target(), view: DesignViewState(), surface: "design") {
            order.append("focus")
        }
        XCTAssertEqual(order, ["focus", "request"])

        quick.reset()
        XCTAssertNil(quick.outcome)
    }

    /// Lets the `Task` a `reload()` started run.
    private func settle() async {
        for _ in 0..<5 { await Task.yield() }
    }
}

@MainActor
final class HistoryClientFake: DesignRefineClient {
    var history = DesignPageHistory()
    var historyFailure: String?
    private(set) var historyReads = 0
    /// The history after a successful step.
    var afterStep: DesignPageHistory?
    var stepAnswer = DesignPageStepAnswer()
    var stepFailure: String?
    private(set) var steps: [(step: DesignHistoryStep, ref: String, expectedId: String?, sessionId: String)] = []
    var quickAnswer: DesignQuickEditOutcome = .sentToChat
    var quickFailure: String?
    var onQuick: (() -> Void)?
    private(set) var quickRequests: [DesignQuickEditRequest] = []

    /// The answers to the writes, in order (a write past them answers a bare success).
    var editAnswers: [DesignEditAnswer] = []
    var editFailure: Error?
    private(set) var written: [(edit: DesignEditRequest, preview: Bool, expected: Double?, sessionId: String)] = []

    func editDesignPage(
        ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String
    ) async throws -> DesignEditAnswer {
        written.append((edit, preview, expectedModifiedAtMs, sessionId))
        if let editFailure { throw editFailure }
        return editAnswers.isEmpty ? DesignEditAnswer() : editAnswers.removeFirst()
    }

    func designPageHistory(ref: String, sessionId: String) async throws -> DesignPageHistory {
        historyReads += 1
        if let historyFailure { throw APIError.serverError(historyFailure) }
        return history
    }

    func stepDesignPage(
        _ step: DesignHistoryStep, ref: String, expectedId: String?, sessionId: String
    ) async throws -> DesignPageStepAnswer {
        steps.append((step, ref, expectedId, sessionId))
        if let stepFailure { throw APIError.serverError(stepFailure) }
        if let afterStep { history = afterStep }
        return stepAnswer
    }

    func requestQuickEdit(_ request: DesignQuickEditRequest) async throws -> DesignQuickEditOutcome {
        quickRequests.append(request)
        onQuick?()
        if let quickFailure { throw APIError.serverError(quickFailure) }
        return quickAnswer
    }
}
