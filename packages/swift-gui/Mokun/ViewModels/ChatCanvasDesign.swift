// ChatCanvasDesign.swift
// The Design preview's page tools on a page in the Canvas (docs/tracker/
// Design-Everywhere-Plan.md, P14 Tier 2): comment pins on elements, Improve for
// a page that was designed, the page's earlier versions and the selection bar.
// The pins, the versions and the requests are the Design tab's own stores and IPC
// (`DesignCommentsStore`, `DesignVersionsStore`, `requestDesignAction`); this
// only decides when the Canvas offers them and what a pick means (ask in chat,
// or the bar). An answer applies only while the Canvas still shows the page it
// was started on (`DesignActionTarget`). Which tools a page has is its kind's row
// in `pageKinds` of `contracts/ui-actions.json` (`MokunPageKind`, named by the
// runtime's `canvasPageKind`): the pane passes `offersReview` (Improve) and
// `offersEditing` (the selection bar, quick edit, ⌘Z / ⇧⌘Z) from it. The bar
// is the Design tab's own (`DesignSelectionBar`) over the Design tab's own stores
// (`DesignSelectStore`, `DesignEditStore`, `DesignPageHistoryStore`,
// `DesignQuickEditStore`). Tweaks and variants stay in the Design tab.

import Foundation
import Observation

@MainActor
@Observable
final class ChatCanvasDesign {
    /// What the next click in the page does.
    enum Purpose: Equatable {
        /// The element becomes a reference chip in the composer.
        case ask
        /// The element gets a comment pin.
        case comment
    }

    enum Panel: Equatable {
        case comments, history
    }

    /// The bar's one element tool: Comment where the page keeps comments, else Select; `waiting` until
    /// the runtime named the page's kind, so the bar shows no tool that then changes.
    enum ElementTool: Equatable {
        case waiting, comment, select
    }

    static func elementTool(kind: MokunPageKind?, offersComments: Bool) -> ElementTool {
        guard kind != nil else { return .waiting }
        return offersComments ? .comment : .select
    }

    let comments = DesignCommentsStore()
    let versions = DesignVersionsStore()
    /// The picked element's bar of a page whose kind has `edit`.
    let select = DesignSelectStore()
    /// Edit mode of the bar's controls.
    let edits = DesignEditStore()
    /// Elements dragged, spaced or resized on the page itself.
    let direct = DesignDirectEditor()
    /// ⌘Z / ⇧⌘Z on the page, and the Undo / Redo rows.
    let history = DesignPageHistoryStore()
    /// A selection changed by one sentence.
    let quickEdit = DesignQuickEditStore()

    /// Waiting for the user's click in the page (the page view's `picking`).
    var isPicking = false
    private(set) var purpose: Purpose = .ask
    /// Comment mode is on: after a comment is saved or its bar closed, the next click picks again.
    private(set) var armed = false
    /// The element a comment is open for, for "Ask in chat" from the comment.
    private(set) var picked: DesignPreviewPick?
    /// The selection a Shift-/Cmd-/Ctrl-click is collecting (the latest `picked`, which names every element); the chip shows it.
    private(set) var collected: DesignPreviewPick?
    /// The panel over the page's top-trailing corner.
    var panel: Panel?
    /// A failed request or a pick the page refused.
    private(set) var error: String?
    /// The page may be improved: the runtime marks it as a design.
    private(set) var offersReview = false
    /// The page's kind has `edit`: the selection bar, quick edit and undo / redo.
    private(set) var offersEditing = false
    /// What an undo or redo just did, until dismissed.
    private(set) var stepNotice: DesignNotice?

    @ObservationIgnored weak var client: (any DesignTabClient)? {
        didSet {
            comments.client = client
            versions.client = client
            history.client = client
            quickEdit.client = client
            edits.client = client
            direct.client = client
            select.client = client
        }
    }
    /// Where pins show as markers and the picked element is outlined; ⌘Z in the page steps the history.
    @ObservationIgnored weak var host: DesignPreviewHost? {
        didSet {
            comments.preview = host
            edits.preview = host
            direct.preview = host
            select.preview = host
            host?.onDirectEdit = { [weak self] gesture in self?.direct.apply(gesture) }
            host?.onHistoryStep = { [weak self] step in self?.stepHistory(step) }
            host?.onTextEdited = { [weak self] selector, text, runs in self?.edits.adoptInlineText(selector: selector, text: text, runs: runs) }
            host?.onTyping = { [weak self] selector in self?.edits.beganTyping(selector: selector) }
            host?.onTextDone = { [weak self] in self?.edits.textDone() }
        }
    }
    @ObservationIgnored private var page: DesignPreviewPage?
    @ObservationIgnored private var drafting = false
    @ObservationIgnored private let requests = SerialTaskQueue()

    init() {
        versions.onShownChange = { [weak self] in self?.endPicking() }
        history.externalLock = { [weak self] in self?.lock() }
        history.onStepped = { [weak self] step, answer in self?.pageStepped(step, answer) }
        quickEdit.history = history
        quickEdit.onApplied = { [weak self] _ in self?.pageWritten() }
        select.comments = comments
        select.edits = edits
        select.quickEdit = quickEdit
        direct.edits = edits
        direct.select = select
        select.viewState = { [weak self] in self?.viewState ?? DesignViewState() }
    }

    /// What the Canvas shows now — version, deck slide, film moment, device — sent with every request and reference.
    var viewState: DesignViewState {
        DesignViewState.current(of: host, version: versions.shownRunId)
    }

    /// The page the tools act on (and the earlier version shown of it); nil without a chat page.
    var target: DesignActionTarget? {
        page.map { DesignActionTarget(sessionId: $0.sessionId, ref: $0.ref, version: versions.shownRunId) }
    }

    var offersComments: Bool { page != nil }

    /// The page the bar and the tools act on.
    var shownPage: DesignPreviewPage? { page }

    /// Why a comment or Improve waits (a disabled row's reason); nil when available.
    func lock(running: Bool = false) -> String? {
        DesignActionGate.reason(viewingEarlier: versions.isViewingEarlier, drafting: drafting, running: running)
    }

    /// Why Select → ask waits: it names an element of the current file.
    private var askLock: String? {
        DesignActionGate.reason(viewingEarlier: versions.isViewingEarlier)
    }

    /// Comment mode shows as on while it waits for a click or a comment is open.
    var isCommenting: Bool {
        purpose == .comment && armed && (isPicking || comments.pending != nil)
    }

    var shownError: String? { error ?? comments.error ?? edits.error ?? direct.error ?? history.error ?? quickEdit.error }

    func clearError() {
        error = nil
        comments.clearError()
        edits.clearError()
        direct.clearError()
        history.clearError()
        quickEdit.clearError()
    }

    /// The confirmation under the header: an undo or redo, else a quick edit.
    var notice: DesignNotice? { stepNotice ?? quickEdit.notice }

    func dismissNotice() {
        stepNotice = nil
        quickEdit.clear()
    }

    /// The page the Canvas shows now (`nil` when it is no page the tools can address).
    /// `modifiedAt` is the file's write time: a new write ends viewing an earlier version.
    func show(_ next: DesignPreviewPage?, drafting: Bool, offersReview: Bool, offersEditing: Bool = false) {
        let samePage = next?.id == page?.id
        page = next
        self.drafting = drafting
        self.offersReview = next != nil && offersReview
        self.offersEditing = next != nil && offersEditing
        if !samePage {
            endPicking()
            panel = nil
            error = nil
            stepNotice = nil
            quickEdit.reset()
            direct.reset()
        }
        // A draft is no page yet: its pins, its edits and its history wait for the file.
        comments.setTarget(sessionId: drafting ? nil : next?.sessionId, path: drafting ? nil : next?.ref)
        let editable = !drafting && self.offersEditing
        edits.setPage(sessionId: editable ? next?.sessionId : nil, ref: editable ? next?.ref : nil)
        history.setTarget(sessionId: editable ? next?.sessionId : nil, ref: editable ? next?.ref : nil, modifiedAt: next?.modifiedAt)
        versions.setPage(next)
    }

    /// The runtime's write time of the page (`canvasPageKind`): the baseline the next edit names.
    func pageWriteTime(_ modifiedAtMs: Double) {
        edits.noteWritten(modifiedAtMs)
    }

    /// The Canvas left the screen (requests already sent run to the end).
    func cancelPendingWork() {
        history.cancelPendingWork()
    }

    // MARK: Picking

    /// Select → ask in chat, or Comment: a second press of the same verb leaves the mode.
    func toggle(_ next: Purpose) {
        if isPicking && purpose == next {
            endPicking()
            return
        }
        guard (next == .comment ? lock() : askLock) == nil else { return }
        if next == .comment && !offersComments { return }
        dropPick()
        error = nil
        purpose = next
        armed = next == .comment
        isPicking = true
        // Comment mode lists the page's comments beside the page, as the Design tab's panel does.
        if next == .comment { panel = .comments }
    }

    /// The page agent's pick, in comment mode: the element waits for its text.
    func adopt(_ pick: DesignPreviewPick) {
        guard purpose == .comment else { return }
        guard let anchor = pick.anchor else {
            error = String(localized: "That element cannot be selected.")
            return
        }
        error = nil
        // A plain click replaced what was collected; the pick's own outline takes its place.
        collected = nil
        picked = pick
        if offersEditing {
            // The bar takes the element with its comment open: the tool that picked it was Comment.
            select.take(pick, opensComment: true)
        } else {
            host?.setSelection(pick.selector)
            comments.begin(anchor)
        }
    }

    /// A Shift-/Cmd-/Ctrl-click added an element or took one out: the mode stays on, the chip counts.
    func collect(_ pick: DesignPreviewPick) {
        guard isPicking else { return }
        error = nil
        collected = pick
    }

    /// The collected selection shrank to nothing; picking goes on.
    func collectionEmptied() {
        collected = nil
    }

    /// The page ended the mode (a pick, Esc in the page): what was collected goes with it.
    func pickingEnded() {
        guard collected != nil else { return }
        collected = nil
        host?.setSelection(nil)
    }

    /// The page refused the element (inside a component or a frame); picking goes on.
    func refuse(_ reason: DesignPreviewPickRefusal) {
        error = reason.message
    }

    /// The comment is saved or its card closed: while comment mode is on, the next click picks the next element.
    func finishComment() {
        dropPick()
        if armed { isPicking = true }
    }

    /// Leaves the mode: no click is awaited and no card stays open.
    func endPicking() {
        isPicking = false
        armed = false
        if panel == .comments { panel = nil }
        dropPick()
    }

    private func dropPick() {
        select.close()
        comments.cancelPending()
        if picked != nil || collected != nil { host?.setSelection(nil) }
        picked = nil
        collected = nil
    }

    // MARK: Panels

    func togglePanel(_ next: Panel) {
        panel = panel == next ? nil : next
    }

    // MARK: Improve

    /// The runtime words the message and sends it into the page's chat. One id per
    /// user action: the runtime sends a repeat of it once.
    func request(_ kind: DesignActionKind, changed: DesignPageDrift? = nil, running: Bool) {
        guard offersReview, lock(running: running) == nil, let started = target, let client else { return }
        error = nil
        let messageId = UUID().uuidString
        let view = viewState
        requests.enqueue { [weak self] in
            do {
                try await client.requestDesignAction(
                    kind, ref: started.ref, other: nil, changed: changed, view: view,
                    sessionId: started.sessionId, clientMessageId: messageId, second: nil
                )
            } catch {
                guard let self, started.samePage(as: self.target) else { return }
                self.error = DesignFailure.text(error)
            }
        }
    }

    // MARK: Undo / redo

    /// ⌘Z / ⇧⌘Z in the page or a menu row.
    func stepHistory(_ step: DesignHistoryStep) {
        guard history.canStep(step) else { return }
        // Changes not written yet go back to what the page has instead of stepping the history.
        if step == .undo, edits.hasChanges {
            edits.takeBackPending()
            return
        }
        // The step writes the page: what the bar changed is written first.
        select.close()
        requests.enqueue { [history, edits] in
            await edits.flush()
            await history.perform(step)
        }
    }

    /// The runtime wrote the page back: the Canvas loads it where the reader is, and the user reads what happened.
    private func pageStepped(_ step: DesignHistoryStep, _ answer: DesignPageStepAnswer) {
        pageWritten()
        if let modifiedAtMs = answer.modifiedAtMs { edits.noteWritten(modifiedAtMs) }
        quickEdit.clear()
        guard let change = answer.change else { return }
        stepNotice = DesignNotice(
            text: step == .undo ? String(localized: "Undone: \(change.label)") : String(localized: "Redone: \(change.label)")
        )
    }

    /// The runtime wrote the page without a request of this client's (an undo, a quick edit).
    private func pageWritten() {
        endPicking()
        error = nil
        stepNotice = nil
        host?.reload()
    }

    // MARK: Quick edit

    /// The chat started or stopped generating: the tag of a sentence that went on as a turn ends with it.
    func turnRunning(_ running: Bool) {
        quickEdit.turnRunning(running)
    }

    /// Why a quick edit waits; nil when it can be sent.
    var quickEditLock: String? { offersEditing ? lock() : nil }

    /// `pick` (a collected selection) changed by one sentence. True once the runtime took it, written
    /// or sent into the chat as an ordinary turn.
    func sendQuickEdit(_ sentence: String, pick: DesignPreviewPick, shownChat: String? = nil) async -> Bool {
        guard offersEditing, lock() == nil, let started = target else { return false }
        await edits.flush()
        error = nil
        stepNotice = nil
        return await quickEdit.send(
            sentence, elements: pick.selection, target: DesignActionTarget(sessionId: started.sessionId, ref: started.ref),
            view: viewState, surface: "canvas",
            subject: DesignJobSubject(pick: pick, scroll: host?.lastScroll ?? .zero)
        )
    }
}
