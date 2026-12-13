// DesignTabStore+Notes.swift
// The notes pane under a deck page's canvas: which slide's notes it shows, when they can be
// edited, and what a written note does to the slide list and the page's write time.

import Foundation

extension DesignTabStore {
    /// The slide the preview shows, with the notes the file has for it; nil for a page that is not a deck.
    var deckNotesSubject: DeckNotesStore.Subject? {
        guard let page = shownPage else { return nil }
        let target = DesignActionTarget(sessionId: page.sessionId, ref: page.ref)
        let slides = deckStripSlides
        guard let index = preview.deckPosition?.index ?? notes.slide(on: target) ?? slides.first?.index,
              let slide = slides.first(where: { $0.index == index })
        else { return nil }
        return DeckNotesStore.Subject(page: target, slide: index, notes: slide.notes)
    }

    /// Why the notes cannot be edited now (the actions' own reasons); nil when they can.
    func deckNotesLock(running: Bool) -> String? {
        actionLock(running: running)
    }

    func wireNotes() {
        notes.seenWriteTime = { [weak self] in
            guard let self, let page = self.shownPage else { return nil }
            return max(page.modifiedAt, self.edits.writeBaseline() ?? 0)
        }
        notes.onWritten = { [weak self] written in self?.deckNotesWritten(written) }
        notes.onStale = { [weak self] _ in self?.refreshDeckStrip(force: true) }
        deckStrip.onRead = { [weak self] in
            guard let self else { return }
            self.notes.retryAfterReread(self.deckNotesSubject)
        }
    }

    /// The runtime took a note: the slide list follows, and the page's new write time is the next change's baseline.
    private func deckNotesWritten(_ written: DeckNotesStore.Written) {
        deckStrip.noteWritten(written.notes, slide: written.slide, on: written.page)
        if let stamp = written.modifiedAtMs, edits.page?.samePage(as: written.page) == true {
            edits.noteWritten(stamp)
        }
    }
}
