// DesignTabStore+Refine.swift
// The Design tab's side of the refine loop: ⌘Z / ⇧⌘Z on the previewed page, a quick edit of the selection and the
// gestures Edit mode lets the user make on the page itself. The stores are the
// ones the chat Canvas shares (`DesignPageHistoryStore`, `DesignQuickEditStore`);
// this only says what the Design tab does when the page was written.

import Foundation

extension DesignTabStore {
    func wireRefine() {
        history.externalLock = { [weak self] in self?.actionLock() }
        history.onStepped = { [weak self] step, answer in self?.pageStepped(step, answer) }
        quickEdit.history = history
        select.quickEdit = quickEdit
        quickEdit.onApplied = { [weak self] modifiedAtMs in self?.pageWritten(modifiedAtMs) }
        direct.preview = preview
        direct.edits = edits
        wireNotes()
        direct.select = select
        wireMoments()
        preview.onHistoryStep = { [weak self] step in self?.stepHistory(step) }
        preview.onDeselected = { [weak self] in self?.select.deselect() }
        preview.onDirectEdit = { [weak self] gesture in self?.direct.apply(gesture) }
    }

    /// Every store that starts a paint moment shares the tab's clock; the host ends them when a load is up.
    private func wireMoments() {
        preview.moments = moments
        history.moments = moments
        quickEdit.moments = moments
        direct.moments = moments
        edits.moments = moments
        moments.send = { [weak self] sessionId, report in
            guard let client = self?.client else { return }
            Task { await client.reportDesignTiming(report, sessionId: sessionId) }
        }
    }

    // MARK: Undo / redo

    /// ⌘Z / ⇧⌘Z or a menu row. Changes not written yet go back to what the page has instead of stepping the
    /// history; changes being written finish first, then the step takes them back.
    func stepHistory(_ step: DesignHistoryStep) {
        guard history.canStep(step) else { return }
        if step == .undo, edits.hasChanges {
            edits.takeBackPending()
            return
        }
        edits.flushThen { [weak self] in
            guard let self else { return }
            Task { await self.history.perform(step) }
        }
    }

    /// The chat started or stopped generating: a turn the client handed work to (a sentence that fell back,
    /// notes handed to Mokun) is over when it stops.
    func turnRunning(_ running: Bool) {
        quickEdit.turnRunning(running)
        comments.turnRunning(running)
    }

    /// The runtime wrote the page back: the preview loads it where the reader is, and the user reads what happened.
    private func pageStepped(_ step: DesignHistoryStep, _ answer: DesignPageStepAnswer) {
        pageWritten(answer.modifiedAtMs)
        quickEdit.clear()
        guard let change = answer.change else { return }
        notice = DesignNotice(
            text: step == .undo ? String(localized: "Undone: \(change.label)") : String(localized: "Redone: \(change.label)")
        )
    }

    /// The runtime wrote the page without this client's Edit session (an undo, a quick edit): what
    /// acted on the earlier file ends, the write time is the next change's baseline, the page loads.
    private func pageWritten(_ modifiedAtMs: Double?) {
        endActionsOnCurrentFile()
        if let modifiedAtMs { edits.noteWritten(modifiedAtMs) }
        previewError = nil
        notice = nil
        preview.reload()
    }

    // MARK: Quick edit

    /// Why a quick edit waits (the actions' own reasons); nil when it can be sent.
    var quickEditLock: String? { actionLock() }

    /// `pick` (one element or a collected selection) changed by one sentence. True once the runtime took
    /// it, written or sent into the chat as an ordinary turn; the page's chat comes up first when it is another's.
    func sendQuickEdit(_ sentence: String, pick: DesignPreviewPick, shownChat: String?) async -> Bool {
        guard quickEditLock == nil, let page = shownPage else { return false }
        // The sentence acts on the page as the user left it.
        await edits.flush()
        let sessionId = page.sessionId.isEmpty ? (shownChat ?? "") : page.sessionId
        guard !sessionId.isEmpty else { return false }
        previewError = nil
        notice = nil
        return await quickEdit.send(
            sentence, elements: pick.selection, target: DesignActionTarget(sessionId: sessionId, ref: page.ref),
            view: actionView, surface: "design", subject: DesignJobSubject(pick: pick, scroll: preview.lastScroll)
        ) { [weak self] in
            try await self?.focusChat(of: page, shownChat: shownChat)
        }
    }
}
