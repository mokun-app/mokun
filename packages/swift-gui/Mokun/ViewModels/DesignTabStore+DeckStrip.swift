// DesignTabStore+DeckStrip.swift
// The slide strip of a deck page in the Design preview: which page it lists,
// when it reads the slides again, and what a click, a key, a reorder, a delete or
// a duplicate does. Each change is written as the page agent's own gestures are
// (`DesignDirectEditor`): one undoable step.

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

    /// Why slides cannot be changed now (the actions' own reasons, or an earlier change still being
    /// written and read back — the strip's selectors are positional); nil when they can.
    var deckReorderLock: String? {
        if let lock = actionLock() { return lock }
        return DeckSlideOrder.pendingReason(writing: direct.isWriting || deckStrip.isPreparing, reading: deckStrip.isReading)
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
            deckStrip.cursor = slide.index
            return goToSlide(slide)
        }
        deckStrip.extendSelection(to: slide, shift: shift)
    }

    /// The slide the strip stands on: the one just chosen, else the one the page shows.
    var deckStripCurrent: Int? {
        deckStrip.cursor ?? preview.deckPosition?.index
    }

    /// An arrow key: the previous or next slide.
    func stepSlide(by offset: Int) {
        let slides = deckStripSlides
        guard let current = deckStripCurrent,
              let next = slides.first(where: { $0.index == current + offset }) else { return }
        clickSlide(next, command: false, shift: false)
    }

    /// Delete or duplicate from a row's menu (`slide`) or the keyboard (nil).
    func changeSlides(_ change: DeckSlideChange, at slide: DeckSlideNotes? = nil) {
        guard deckReorderLock == nil else { return }
        let slides = deckStripSlides
        let targets = DeckSlideChange.targets(at: slide, selection: deckStrip.selection, current: deckStripCurrent, in: slides)
        guard !targets.isEmpty, targets.allSatisfy({ !$0.selector.isEmpty }) else { return }
        if change == .delete, let reason = DeckSlideChange.keepsOneReason(removing: targets.count, of: slides.count) {
            notice = DesignNotice(text: reason)
            return
        }
        let count = slides.count
        writeSlides(change.edit(for: targets)) { change.slideToShow(taking: targets, reading: $0, count: count) }
    }

    /// Saves the move (a selected block too) as one undoable change. The reader stays on the slide they
    /// are looking at, which the move renumbered.
    func reorderSlide(_ move: DeckSlideOrder.Move?) {
        guard let move, deckReorderLock == nil else { return }
        let count = deckStrip.slides.count
        writeSlides(DeckSlideOrder.edit(for: move)) { reading in
            reading.map { DeckSlideOrder.index(of: $0, after: move, count: count) }
        }
    }

    /// Writes a change of the slides once Edit, Fine-tune and notes drafts are written: the change
    /// renumbers the slides they were made on.
    private func writeSlides(_ edit: DesignDirectEdit, show: @escaping (Int?) -> Int?) {
        let page = edits.page
        deckStrip.isPreparing = true
        edits.flushThen { [weak self] in
            guard let self else { return }
            guard self.notes.owesWrite else { return self.applySlides(edit, of: page, show: show) }
            Task {
                await self.notes.flushAndWait()
                self.applySlides(edit, of: page, show: show)
            }
        }
    }

    /// The write itself, then the written page is loaded (`show`: the slide to be on, from the one
    /// being read) and the slides are read again. Nothing is written once another page is open or the
    /// file is locked: the selectors name slides of `page`.
    private func applySlides(_ edit: DesignDirectEdit, of page: DesignActionTarget?, show: @escaping (Int?) -> Int?) {
        deckStrip.isPreparing = false
        guard let page, page == edits.page, actionLock() == nil else { return }
        let before = preview.deckPosition?.index
        direct.apply(edit) { [weak self] in
            guard let self else { return }
            // Where the reader is now: they may have gone elsewhere while the change was written.
            let reading = self.preview.deckPosition?.index ?? before
            self.endActionsOnCurrentFile()
            self.deckStrip.clearSelection()
            self.preview.reload(slide: show(reading))
            self.refreshDeckStrip(force: true)
        }
    }
}
