// DeckNotesStore.swift
// The speaker notes of the slide a deck page shows, edited in the pane under the canvas. The
// text is a draft that is written (`editDesignPage` kind `notes`, one undoable change) a moment
// after typing stops and at once when the slide, the page or the pane goes away. Writes go one
// after the other, each on the write time the client last saw; a `stale` answer keeps the text
// and asks the owner to read the slides again.

import CoreGraphics
import Foundation
import Observation

/// How tall the notes pane is and may be.
enum DeckNotesMetrics {
    /// A handle and a line or two of notes.
    static let minimumHeight: CGFloat = MokunControlSize.row + MokunControlSize.miniIcon
    static let defaultHeight = Double(MokunControlSize.row * 3)
    /// Share of the canvas column the pane may take, so the slide stays the main thing.
    /// @provenance design
    static let maximumShare: CGFloat = 0.5

    static func clamped(_ height: Double, available: CGFloat) -> CGFloat {
        let maximum = max(minimumHeight, available * maximumShare)
        return min(max(CGFloat(height), minimumHeight), maximum)
    }
}

/// The pure decisions of saving notes.
enum DeckNotesText {
    /// What goes on the wire: lines joined by "\n".
    static func normalized(_ text: String) -> String {
        text.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
    }

    static func differs(_ draft: String, from saved: String) -> Bool {
        normalized(draft) != normalized(saved)
    }

    /// The write time a save names: the newer of what the client saw before typing and what its own
    /// earlier note writes returned (a write queued behind another must not look stale to it).
    static func baseline(captured: Double?, written: Double?) -> Double? {
        switch (captured, written) {
        case (let seen?, let own?): return max(seen, own)
        case (let seen?, nil): return seen
        case (nil, let own?): return own
        case (nil, nil): return nil
        }
    }
}

@MainActor
@Observable
final class DeckNotesStore {
    /// The slide the pane shows and the notes the file has for it.
    struct Subject: Equatable {
        let page: DesignActionTarget
        let slide: Int
        let notes: String
    }

    /// A note write that the runtime took.
    struct Written: Equatable {
        let page: DesignActionTarget
        let slide: Int
        let notes: String
        let modifiedAtMs: Double?
    }

    private struct Anchor: Equatable {
        let page: DesignActionTarget
        let slide: Int
    }

    private struct Job {
        let anchor: Anchor
        let text: String
        let seen: Double?
        /// The one automatic write after a `stale` answer.
        var isRetry = false
    }

    /// Quiet time after the last keystroke before the notes are written.
    /// @provenance design
    static let settleDelay: Duration = .milliseconds(800)

    private(set) var draft = ""
    private(set) var error: String?

    @ObservationIgnored weak var client: (any DesignRefineClient)?
    /// The write time of the shown page as the client sees it now.
    @ObservationIgnored var seenWriteTime: () -> Double? = { nil }
    @ObservationIgnored var onWritten: ((Written) -> Void)?
    /// The page changed meanwhile: the owner reads its slides again.
    @ObservationIgnored var onStale: ((DesignActionTarget) -> Void)?
    @ObservationIgnored private var anchor: Anchor?
    /// What the file holds for the anchored slide, as far as the client knows.
    @ObservationIgnored private var saved = ""
    @ObservationIgnored private var seen: Double?
    @ObservationIgnored private var lastSent: (anchor: Anchor, text: String)?
    @ObservationIgnored private var written: (page: DesignActionTarget, stamp: Double)?
    @ObservationIgnored private var queue: [Job] = []
    /// The writes under way; nil when the writer is idle.
    @ObservationIgnored private var drainTask: Task<Void, Never>?
    /// A `stale` answer waits for the slides to be read again, then the draft is written once more.
    @ObservationIgnored private var retryArmed = false
    @ObservationIgnored private var settle: Task<Void, Never>?

    /// Every store, so a quitting app can reach the notes not yet written (`DesignEditStore.flushAll`).
    static let live = NSHashTable<DeckNotesStore>.weakObjects()

    init() {
        Self.live.add(self)
    }

    /// The draft differs from the file, or a write is still under way.
    var owesWrite: Bool {
        drainTask != nil || (anchor != nil && DeckNotesText.differs(draft, from: saved))
    }

    /// Writes what was typed and waits until the writer is idle.
    func flushAndWait() async {
        flush()
        await drainTask?.value
    }

    /// The slide the pane is on, while it stays on `page` (the deck is loading again, so the preview
    /// does not know its slide yet).
    func slide(on page: DesignActionTarget) -> Int? {
        anchor.flatMap { $0.page.samePage(as: page) ? $0.slide : nil }
    }

    /// The pane shows `subject` (nil: no deck slide). Another slide or page first writes what was typed.
    func follow(_ subject: Subject?) {
        guard let subject else {
            flush()
            reset()
            return
        }
        let next = Anchor(page: subject.page, slide: subject.slide)
        if next != anchor {
            flush()
            anchor = next
            draft = subject.notes
            saved = subject.notes
            seen = nil
            lastSent = nil
            error = nil
        } else {
            // A re-read never replaces what the user is typing.
            if !DeckNotesText.differs(draft, from: saved) { draft = subject.notes }
            saved = subject.notes
        }
    }

    func edit(_ text: String) {
        guard anchor != nil, text != draft else { return }
        draft = text
        seen = seenWriteTime()
        settle?.cancel()
        settle = nil
        guard DeckNotesText.differs(draft, from: saved) else { return }
        settle = Task { [weak self] in
            try? await Task.sleep(for: Self.settleDelay)
            guard !Task.isCancelled else { return }
            self?.flush()
        }
    }

    /// The slides were read again after a `stale` answer: `subject` is the fresh file, and a draft that
    /// still differs from it is written once more on the newer write time. A second `stale` ends it.
    func retryAfterReread(_ subject: Subject?) {
        follow(subject)
        guard retryArmed else { return }
        retryArmed = false
        flush(retry: true)
    }

    /// Writes the draft now when it differs from the file.
    func flush(retry: Bool = false) {
        settle?.cancel()
        settle = nil
        guard let anchor, DeckNotesText.differs(draft, from: saved) else { return }
        let text = DeckNotesText.normalized(draft)
        if let lastSent, lastSent.anchor == anchor, lastSent.text == text { return }
        lastSent = (anchor, text)
        queue.removeAll { $0.anchor == anchor }
        let seenNow = retry
            ? DeckNotesText.baseline(captured: seenWriteTime(), written: seen)
            : (seen ?? seenWriteTime())
        queue.append(Job(anchor: anchor, text: text, seen: seenNow, isRetry: retry))
        guard drainTask == nil else { return }
        drainTask = Task { [weak self] in await self?.drain() }
    }

    func clearError() {
        error = nil
    }

    /// A page change that leaves nothing to show: the draft belongs to a slide that is gone.
    func reset() {
        retryArmed = false
        anchor = nil
        draft = ""
        saved = ""
        seen = nil
        lastSent = nil
        error = nil
    }

    func cancelPendingWork() {
        flush()
    }

    private func drain() async {
        while !queue.isEmpty {
            await write(queue.removeFirst())
        }
        drainTask = nil
    }

    private func write(_ job: Job) async {
        guard let client else { return }
        let own = written.flatMap { $0.page.samePage(as: job.anchor.page) ? $0.stamp : nil }
        let edit = DesignDirectEdit(
            edit: ["kind": "notes", "slide": job.anchor.slide, "notes": job.text], selection: []
        )
        do {
            let answer = try await client.editDesignPage(
                ref: job.anchor.page.ref, edit: .direct(edit), preview: false,
                expectedModifiedAtMs: DeckNotesText.baseline(captured: job.seen, written: own),
                sessionId: job.anchor.page.sessionId
            )
            if let stamp = answer.modifiedAtMs { written = (job.anchor.page, stamp) }
            if anchor == job.anchor { saved = job.text }
            if anchor == job.anchor || job.isRetry { error = nil }
            onWritten?(Written(page: job.anchor.page, slide: job.anchor.slide, notes: job.text, modifiedAtMs: answer.modifiedAtMs))
        } catch {
            lastSent = nil
            queue.removeAll { $0.anchor.page.samePage(as: job.anchor.page) }
            if (error as? DesignFailure)?.isStale == true {
                self.error = String(localized: "The page changed in the meantime. Saving your notes again…")
                if !job.isRetry {
                    retryArmed = true
                    onStale?(job.anchor.page)
                }
            } else {
                self.error = DesignFailure.text(error)
            }
        }
    }
}
