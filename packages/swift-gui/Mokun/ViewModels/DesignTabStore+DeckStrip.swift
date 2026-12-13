// DesignTabStore+DeckStrip.swift
// The slide strip of a deck page in the Design preview: which page it lists,
// when it reads the slides again, and what a click or a reorder does. The
// reorder is the direct edit of the page agent's own drag (`DesignDirectEditor`).

import AppKit
import Foundation

extension DesignTabStore {
    /// What the strip lists: slides of the page the preview shows, nothing while an earlier version
    /// or a draft is on screen (the slides are the current file's).
    var deckStripSlides: [DeckSlideNotes] {
        guard !isDrafting, !versions.isViewingEarlier, let page = shownPage,
              deckStrip.page?.samePage(as: DesignActionTarget(sessionId: page.sessionId, ref: page.ref)) == true
        else { return [] }
        return deckStrip.slides
    }

    /// Changes whenever the slides have to be read again: another page, another write, a version or draft.
    var deckStripKey: String {
        guard let page = shownPage, !isDrafting, !versions.isViewingEarlier else { return "" }
        return "\(page.sessionId)|\(page.ref)|\(page.modifiedAt)"
    }

    func refreshDeckStrip(force: Bool = false) {
        guard let page = shownPage, !isDrafting, !versions.isViewingEarlier else {
            deckStrip.clear()
            return
        }
        deckStrip.refresh(
            of: DesignActionTarget(sessionId: page.sessionId, ref: page.ref), modifiedAt: page.modifiedAt,
            client: client, force: force
        )
    }

    /// Why slides cannot be reordered now (the actions' own reasons, or an earlier reorder still being
    /// written and read back — the strip's selectors are positional); nil when they can.
    var deckReorderLock: String? {
        if let lock = actionLock() { return lock }
        return DeckSlideOrder.pendingReason(writing: direct.isWriting, reading: deckStrip.isReading)
    }

    /// The slide's picture when it has arrived (`DeckThumbnailLoader`); the strip never waits for it.
    func slideThumbnail(_ slide: DeckSlideNotes) -> NSImage? {
        deckStrip.thumbnails.image(for: slide, writtenAt: shownPage?.modifiedAt ?? 0)
    }

    func wantSlideThumbnail(_ slide: DeckSlideNotes) {
        deckStrip.thumbnails.want(slide, writtenAt: shownPage?.modifiedAt ?? 0)
    }

    func releaseSlideThumbnail(_ slide: DeckSlideNotes) {
        deckStrip.thumbnails.release(slide, writtenAt: shownPage?.modifiedAt ?? 0)
    }

    func goToSlide(_ slide: DeckSlideNotes) {
        preview.goDeck(.goto(slide.index))
    }

    /// A click on a slide: Command or Shift gathers it into the selection, a plain click goes there and clears it.
    func clickSlide(_ slide: DeckSlideNotes, command: Bool, shift: Bool) {
        guard command || shift else {
            deckStrip.clearSelection()
            return goToSlide(slide)
        }
        deckStrip.extendSelection(to: slide, shift: shift)
    }

    /// Saves the move (a selected block too) as one undoable change, then loads the written page and reads the slides again.
    /// Edit / Fine-tune changes are written first: the move renumbers the page they were made on.
    func reorderSlide(_ move: DeckSlideOrder.Move?) {
        guard let move, deckReorderLock == nil else { return }
        edits.flushThen { [weak self] in
            guard let self, self.deckReorderLock == nil else { return }
            // The reader stays on the slide they are looking at, which the move renumbered.
            let count = self.deckStrip.slides.count
            let reading = self.preview.deckPosition.map { DeckSlideOrder.index(of: $0.index, after: move, count: count) }
            self.direct.apply(DeckSlideOrder.edit(for: move)) { [weak self] in
                guard let self else { return }
                self.endActionsOnCurrentFile()
                self.preview.reload(slide: reading)
                self.refreshDeckStrip(force: true)
            }
        }
    }
}
