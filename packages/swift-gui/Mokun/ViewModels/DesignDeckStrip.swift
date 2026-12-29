// DesignDeckStrip.swift
// The slide strip beside a deck page in the Design preview: the page's slides
// (`getDesignDeckNotes`), read again when the page was written, and the order
// math of a reorder, a delete and a duplicate. A reorder is the page's own
// direct edit (kind `reorder`) on two slide selectors: slides are siblings in
// the deck stage. Delete and duplicate are the edit kind `slides`.

import Foundation
import Observation

/// Where a slide goes among the others, as the `reorder` direct edit names it.
enum DeckSlideOrder {
    struct Move: Equatable {
        enum Position: String { case before, after }
        let moving: DeckSlideNotes
        let relativeTo: DeckSlideNotes
        let position: Position
        /// The slides of a block that move with `moving`, in the order they land after it.
        var with: [DeckSlideNotes] = []
    }

    /// What a drop of the slide `carried` onto `target` moves: the selection as one block (in deck order) when the
    /// carried slide belongs to a selection of several, else just the slide. Nil for a drop onto itself or onto
    /// a slide of the block, or when a slide involved has no selector.
    static func dropMove(
        carrying carried: String, selection: Set<Int>, onto target: DeckSlideNotes, in slides: [DeckSlideNotes]
    ) -> Move? {
        guard let dragged = slide(carrying: carried, in: slides) else { return nil }
        guard selection.count > 1, selection.contains(dragged.index) else { return drop(dragged, onto: target) }
        let block = slides.filter { selection.contains($0.index) }
        guard !selection.contains(target.index), !target.selector.isEmpty, block.allSatisfy({ !$0.selector.isEmpty }),
              let first = block.first else { return nil }
        return Move(
            moving: first, relativeTo: target, position: dragged.index < target.index ? .after : .before,
            with: Array(block.dropFirst()))
    }

    /// Dropping `moving` on `target`: it takes the target's place, so it lands after a target further
    /// down and before one further up. Nil for the same slide or a slide without a selector.
    static func drop(_ moving: DeckSlideNotes, onto target: DeckSlideNotes) -> Move? {
        guard moving.index != target.index, !moving.selector.isEmpty, !target.selector.isEmpty else { return nil }
        return Move(moving: moving, relativeTo: target, position: moving.index < target.index ? .after : .before)
    }

    /// One place up (`-1`) or down (`1`) in `slides`; nil at the end of the list or without selectors.
    static func step(_ slide: DeckSlideNotes, by offset: Int, in slides: [DeckSlideNotes]) -> Move? {
        guard let at = slides.firstIndex(where: { $0.index == slide.index }) else { return nil }
        let neighbour = at + offset
        guard slides.indices.contains(neighbour), !slide.selector.isEmpty, !slides[neighbour].selector.isEmpty else { return nil }
        return Move(moving: slide, relativeTo: slides[neighbour], position: offset < 0 ? .before : .after)
    }

    /// Why a reorder waits: the slides' selectors are positions, so another move is only sound once the
    /// previous one is written and the strip has read the new order.
    static func pendingReason(writing: Bool, reading: Bool) -> String? {
        guard writing || reading else { return nil }
        return String(localized: "The previous change is still being saved", comment: "Design: why the slides cannot be changed yet")
    }

    /// Where the slide that stood at `index` stands once `move` is applied to a deck of `count` slides.
    static func index(of index: Int, after move: Move, count: Int) -> Int {
        let block = ([move.moving] + move.with).map(\.index)
        var order = Array(0..<count)
        guard Set(block).count == block.count, block.allSatisfy(order.contains), order.contains(move.relativeTo.index) else { return index }
        order.removeAll { block.contains($0) }
        let target = order.firstIndex(of: move.relativeTo.index) ?? 0
        order.insert(contentsOf: block, at: move.position == .before ? target : target + 1)
        return order.firstIndex(of: index) ?? index
    }

    /// The direct edit `editDesignPage` takes.
    static func edit(for move: Move) -> DesignDirectEdit {
        var edit: [String: Any] = [
            "kind": "reorder", "selector": move.moving.selector,
            "relativeTo": move.relativeTo.selector, "position": move.position.rawValue,
        ]
        if !move.with.isEmpty { edit["with"] = move.with.map(\.selector) }
        return DesignDirectEdit(edit: edit, selection: [])
    }

    /// The slide a drag carried (its selector), found in `slides`.
    static func slide(carrying selector: String, in slides: [DeckSlideNotes]) -> DeckSlideNotes? {
        selector.isEmpty ? nil : slides.first { $0.selector == selector }
    }
}

/// Delete or duplicate of whole slides, speaker notes included.
enum DeckSlideChange: String {
    case delete, duplicate

    /// The slides an action on `slide` (nil: from the keyboard) takes: the selection when the action
    /// is on a selected slide or from the keyboard, else that slide, else the one the strip stands on.
    static func targets(
        at slide: DeckSlideNotes?, selection: Set<Int>, current: Int?, in slides: [DeckSlideNotes]
    ) -> [DeckSlideNotes] {
        if let slide, !selection.contains(slide.index) { return [slide] }
        if !selection.isEmpty { return slides.filter { selection.contains($0.index) } }
        return slides.filter { $0.index == current }
    }

    /// Why these slides cannot be deleted; nil when they can.
    static func keepsOneReason(removing: Int, of count: Int) -> String? {
        removing < count ? nil : String(localized: "A deck keeps at least one slide", comment: "Design: why the slide cannot be deleted")
    }

    /// The slide to show once the change is written: after a delete the one the reader was on, or the
    /// next survivor; after a duplicate the first copy.
    func slideToShow(taking targets: [DeckSlideNotes], reading: Int?, count: Int) -> Int? {
        let indices = targets.map(\.index)
        switch self {
        case .duplicate:
            return indices.max().map { $0 + 1 }
        case .delete:
            return reading.map { shown in
                max(0, min(shown - indices.filter { $0 < shown }.count, count - indices.count - 1))
            }
        }
    }

    /// The edit `editDesignPage` takes.
    func edit(for targets: [DeckSlideNotes]) -> DesignDirectEdit {
        DesignDirectEdit(edit: ["kind": "slides", "action": rawValue, "selectors": targets.map(\.selector)], selection: [])
    }
}

@MainActor
@Observable
final class DesignDeckStrip {
    private(set) var slides: [DeckSlideNotes] = []
    /// The page `slides` belong to.
    private(set) var page: DesignActionTarget?
    /// The slides are being read again: their selectors are not the page's current ones yet.
    private(set) var isReading = false
    /// The slides a Command- or Shift-click gathered, by `DeckSlideNotes.index`; a drag of one moves them all.
    private(set) var selection: Set<Int> = []
    /// The slide a click or an arrow key chose that the page has not reported yet.
    var cursor: Int?
    /// A change waits for earlier drafts before it is written: the slides' selectors must hold until then.
    var isPreparing = false
    /// The slides' pictures, by slide hash.
    let thumbnails = DeckThumbnailLoader()
    /// A read finished and the slides are the file's now.
    @ObservationIgnored var onRead: (() -> Void)?
    @ObservationIgnored private var loadedStamp: Double?
    @ObservationIgnored private var task: Task<Void, Never>?

    /// Reads the slides of `target` (nil or a failed read clears them); the same page at the same write
    /// time is not read again unless `force`.
    func refresh(of target: DesignActionTarget?, modifiedAt: Double, client: (any DesignTabClient)?, force: Bool = false) {
        guard let target, let client else {
            clear()
            return
        }
        if !force, target.samePage(as: page), loadedStamp == modifiedAt { return }
        task?.cancel()
        if !target.samePage(as: page) { slides = [] }
        selection = []
        cursor = nil
        page = target
        thumbnails.use(page: target, client: client)
        loadedStamp = modifiedAt
        isReading = true
        task = Task { [weak self] in
            let read = try? await client.designDeckNotes(sessionId: target.sessionId, ref: target.ref)
            guard !Task.isCancelled, let self, target.samePage(as: self.page) else { return }
            self.slides = read ?? []
            if read != nil { self.thumbnails.retain(self.slides, writtenAt: modifiedAt) }
            // A failed read is not the answer for this write: the next refresh asks again.
            if read == nil { self.loadedStamp = nil }
            self.isReading = false
            if read != nil { self.onRead?() }
        }
    }

    /// The notes of `slide` as just written, so the strip and the presenter agree before the next read.
    func noteWritten(_ notes: String, slide: Int, on target: DesignActionTarget) {
        guard target.samePage(as: page), let at = slides.firstIndex(where: { $0.index == slide }) else { return }
        let old = slides[at]
        slides[at] = DeckSlideNotes(
            index: old.index, title: old.title, notes: notes, slideId: old.slideId, hash: old.hash, selector: old.selector
        )
    }

    /// A Command-click toggles the slide in the selection; a Shift-click extends it from the nearest selected one.
    func extendSelection(to slide: DeckSlideNotes, shift: Bool) {
        if shift, let anchor = selection.min(by: { abs($0 - slide.index) < abs($1 - slide.index) }) {
            selection.formUnion(min(anchor, slide.index)...max(anchor, slide.index))
        } else if selection.contains(slide.index) {
            selection.remove(slide.index)
        } else {
            selection.insert(slide.index)
        }
    }

    func clearSelection() { selection = [] }

    func clear() {
        selection = []
        cursor = nil
        task?.cancel()
        slides = []
        page = nil
        isReading = false
        thumbnails.use(page: nil, client: nil)
        loadedStamp = nil
    }
}
