// DesignQuickEditStore.swift
// "Quick edit": a small
// change to a selection in one sentence ("bolder", "more air"). The runtime asks
// the page's chat once, checks the answer against the page file and writes it as
// ONE undoable change (`requestDesignAction` kind `quickEdit`); when the lane does
// not apply, the runtime has already sent the same request as an ordinary turn —
// the client never sends it again. The Design tab and the chat Canvas each own
// one store; the page loads like after any write. While the request is open the
// element carries a tag (`DesignElementJobs`): Cancel aborts the one request, an applied change turns
// the tag into "Changed by Mokun" (View before, Undo), a handed-over sentence keeps the tag until the chat's
// turn ends. Several sentences run side by side. Mirrors Tauri `app/use-design-quick-edit.ts`.

import Foundation
import Observation

@MainActor
@Observable
final class DesignQuickEditStore {
    /// What the last quick edit did, shown as a confirmation until dismissed. A change the runtime named a
    /// run for is confirmed by its tag instead.
    enum Outcome: Equatable {
        /// The lane wrote the change; `changeId` is the history's newest change right after (the one Undo takes back).
        case applied(changeId: String?)
        /// The request went into the chat as an ordinary turn.
        case sentToChat
    }

    /// The tags of the sentences under way and of the last change.
    private(set) var jobs = DesignElementJobs()
    /// A request is open (the collect chip waits on it).
    var isSending: Bool { jobs.hasRunning }
    private(set) var error: String?
    private(set) var outcome: Outcome?
    /// Counts page changes (`reset`): a send started on an earlier one never reports into the next.
    @ObservationIgnored private var page = 0
    @ObservationIgnored private var flights: [String: Task<DesignQuickEditOutcome, Error>] = [:]
    /// The sentence of a request that was cancelled or refused, by the selector it was about: the bar offers it again.
    @ObservationIgnored private var kept: [String: String] = [:]
    @ObservationIgnored private var turn = DesignTurnWatch()
    @ObservationIgnored private var chatRunning = false

    @ObservationIgnored weak var client: (any DesignRefineClient)?
    @ObservationIgnored weak var history: DesignPageHistoryStore?
    /// The lane wrote the page (`modifiedAtMs`: its new write time): the owner loads it.
    @ObservationIgnored var onApplied: ((Double?) -> Void)?
    /// Times an applied quick edit until the preview shows it (`refine_painted`); nil: not timed.
    @ObservationIgnored weak var moments: DesignMomentClock?

    /// The confirmation line under the bar; its Undo only while the change it made is still the history's newest.
    var notice: DesignNotice? {
        switch outcome {
        case .none:
            return nil
        case .applied(let changeId):
            let undoable = changeId.flatMap { $0 == history?.nextUndo?.id ? $0 : nil }
            return DesignNotice(text: String(localized: "Quick edit applied"), undoChangeId: undoable)
        case .sentToChat:
            return DesignNotice(text: String(localized: "Sent to the chat — Mokun makes the change there"))
        }
    }

    /// Sends the sentence for `elements` of the page `target` shows. True once the runtime took it
    /// (written, or sent as a turn): the caller closes its input. `prepare` runs first (bringing up
    /// the chat that owns the page); a failure there or in the call is shown and keeps the input.
    /// A request `cancel` aborted returns false without an error. `subject` names what the tag is tied to.
    func send(
        _ sentence: String, elements: [[String: Any]], target: DesignActionTarget, view: DesignViewState,
        surface: String, subject: DesignJobSubject = DesignJobSubject(), prepare: (@MainActor () async throws -> Void)? = nil
    ) async -> Bool {
        let text = sentence.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !elements.isEmpty, let client else { return false }
        let job = DesignElementJob(id: UUID().uuidString, subject: subject)
        jobs.start(job)
        error = nil
        outcome = nil
        let started = page
        defer { if started == page { jobs.finishIfRunning(job.id) } }
        var timing: DesignMomentTicket?
        do {
            try await prepare?()
            // Cancelled while the chat came up.
            guard jobs.job(id: job.id) != nil else {
                if let selector = subject.selectors.first { kept[selector] = text }
                return false
            }
            timing = moments?.begin(.refinePainted, sessionId: target.sessionId, scope: target.ref)
            let request = DesignQuickEditRequest(
                ref: target.ref, elements: elements, message: text, view: view, surface: surface,
                sessionId: target.sessionId, clientMessageId: UUID().uuidString
            )
            let flight = Task { try await client.requestQuickEdit(request) }
            flights[job.id] = flight
            defer { flights[job.id] = nil }
            let answer = try await flight.value
            // The page changed under the call (`reset`): its answer belongs to a page that is gone.
            guard started == page else { return true }
            await take(answer, job: job, timing: timing, started: started)
            return true
        } catch {
            timing?.failed()
            guard started == page else { return false }
            // `cancel` took the tag away before the request unwound: nothing failed.
            if jobs.job(id: job.id) != nil {
                self.error = DesignFailure.text(error)
            }
            if let selector = subject.selectors.first { kept[selector] = text }
            return false
        }
    }

    private func take(_ answer: DesignQuickEditOutcome, job: DesignElementJob, timing: DesignMomentTicket?, started: Int) async {
        switch answer {
        case .applied(_, let modifiedAtMs, let runId):
            onApplied?(modifiedAtMs)
            await history?.load()
            guard started == page else { return }
            jobs.applied(job.id, runId: runId)
            outcome = runId == nil ? .applied(changeId: history?.nextUndo?.id) : nil
        case .sentToChat:
            // Only a write into the page is painted; a turn is the chat's to show.
            timing?.drop()
            outcome = .sentToChat
            jobs.handedToChat(job.id)
            turn.arm(chatRunning: chatRunning)
        }
    }

    /// The tag's Cancel: aborts the open request (nothing is written and no turn follows) and brings the bar back.
    func cancel(_ id: String) {
        guard jobs.job(id: id)?.phase == .running else { return }
        jobs.finish(id)
        flights[id]?.cancel()
    }

    /// The sentence a cancelled or refused request left for the element `selector`; taken once.
    func takeKeptSentence(for selector: String?) -> String? {
        selector.flatMap { kept.removeValue(forKey: $0) }
    }

    /// The user's next click on the page or pick: "Changed by Mokun" goes, the bar is back.
    func dismissChanged() {
        guard jobs.all.contains(where: { if case .changed = $0.phase { true } else { false } }) else { return }
        jobs.dismissChanged()
    }

    /// The chat started or stopped generating: the end of the turn a sentence went on as takes its tag away.
    func turnRunning(_ running: Bool) {
        chatRunning = running
        if turn.observe(running) { jobs.turnEnded() }
    }

    /// The tag of a handed-over turn ends by hand (the chat had no turn to stop).
    func endTurns() {
        turn.disarm()
        jobs.turnEnded()
    }

    func clear() {
        outcome = nil
        dismissChanged()
    }

    func clearError() {
        error = nil
    }

    /// A page change: no tag, confirmation or failure belongs to a page it was not made on.
    func reset() {
        page += 1
        jobs = DesignElementJobs()
        turn.disarm()
        kept = [:]
        outcome = nil
        error = nil
    }
}
