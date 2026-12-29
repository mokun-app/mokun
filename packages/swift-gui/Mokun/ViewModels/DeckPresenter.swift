// DeckPresenter.swift
// Presenter view of a deck page (the Mokun deck stage). The audience window
// shows the slide full screen; the presenter window — on the other screen, or
// an overlay over the slide when there is only one — shows the current and the
// next slide, the speaker notes (`getDesignDeckNotes`), the position and a
// timer. The page agent reports the shown slide (`deck`) and obeys `deckGo`;
// the next slide is a second view of the same page at the address hash of that
// slide. Keys of both windows go through `DeckPresenterKey` to one session, so
// the stage never hears a key twice. Mirrors Tauri `app/use-design-present.ts`.

import MokunGUIKit
import CoreGraphics
import Foundation
import Observation

/// One slide of the deck with its speaker notes (zero-based `index`).
struct DeckSlideNotes: Equatable, Identifiable {
    let index: Int
    let title: String
    let notes: String
    /// The slide's `data-slide-id`; "" when it has none.
    let slideId: String
    /// The runtime's content hash of the slide ("" when absent).
    let hash: String
    /// The canonical edit selector that selects exactly this slide; "" when the runtime names none.
    let selector: String
    /// Still a slide of the copied starter (runtime `starter`): not written yet while a run writes.
    var isStarter = false

    var id: Int { index }

    /// The slide is shown as not written yet: a starter's slide while a run is still writing the deck.
    func isPending(generating: Bool) -> Bool { generating && isStarter }

    /// The slides as the strip names them: a slide still to be written carries none of the starter's title.
    static func asWritten(_ slides: [DeckSlideNotes], generating: Bool) -> [DeckSlideNotes] {
        slides.map { slide in
            guard slide.isPending(generating: generating) else { return slide }
            return DeckSlideNotes(
                index: slide.index, title: "", notes: slide.notes, slideId: slide.slideId, hash: slide.hash,
                selector: slide.selector, isStarter: true
            )
        }
    }

    init(
        index: Int, title: String, notes: String, slideId: String = "", hash: String = "", selector: String = "",
        isStarter: Bool = false
    ) {
        self.index = index
        self.title = title
        self.notes = notes
        self.slideId = slideId
        self.hash = hash
        self.selector = selector
        self.isStarter = isStarter
    }

    /// Tolerant: entries without an index drop out; the list is in slide order.
    static func decodeList(_ value: Any?) -> [DeckSlideNotes] {
        ((value as? [String: Any])?["slides"] as? [[String: Any]] ?? [])
            .compactMap { entry -> DeckSlideNotes? in
                guard let index = DesignPreviewWire.number(entry["index"]), index >= 0, index < 100_000 else { return nil }
                return DeckSlideNotes(
                    index: Int(index), title: entry["title"] as? String ?? "", notes: entry["notes"] as? String ?? "",
                    slideId: entry["id"] as? String ?? "", hash: entry["hash"] as? String ?? "",
                    selector: entry["selector"] as? String ?? "", isStarter: entry["starter"] as? Bool ?? false
                )
            }
            .sorted { $0.index < $1.index }
    }
}

/// What a key does in a presentation window.
enum DeckPresenterAction: Equatable {
    case go(DesignPreviewDeckCommand)
    /// Presenter overlay over the slide (one screen only).
    case toggleOverlay
    case resetTimer
    case end
}

enum DeckPresenterKey {
    private static let left: UInt16 = 123
    private static let right: UInt16 = 124
    private static let down: UInt16 = 125
    private static let up: UInt16 = 126
    private static let space: UInt16 = 49
    private static let pageUp: UInt16 = 116
    private static let pageDown: UInt16 = 121
    private static let home: UInt16 = 115
    private static let end: UInt16 = 119
    private static let escape: UInt16 = 53
    private static let letterP: UInt16 = 35
    private static let letterR: UInt16 = 15

    /// The action of a key press without Command, Option or Control; nil = the window leaves the key alone.
    static func action(keyCode: UInt16, shift: Bool, hasOtherModifiers: Bool, lastSlide: Int?) -> DeckPresenterAction? {
        guard !hasOtherModifiers else { return nil }
        switch keyCode {
        case right, down, pageDown: return shift ? nil : .go(.next)
        case left, up, pageUp: return shift ? nil : .go(.prev)
        case space: return .go(shift ? .prev : .next)
        case home: return .go(.goto(0))
        case end: return lastSlide.map { .go(.goto($0)) }
        case escape: return .end
        case letterP: return .toggleOverlay
        case letterR: return .resetTimer
        default: return nil
        }
    }
}

/// How long the presentation has run; the reset starts over.
struct DeckPresenterClock: Equatable {
    private(set) var startedAt: Date

    init(startedAt: Date = Date()) {
        self.startedAt = startedAt
    }

    func elapsed(at now: Date) -> TimeInterval { max(0, now.timeIntervalSince(startedAt)) }

    mutating func reset(at now: Date = Date()) {
        startedAt = now
    }

    /// `m:ss`, or `h:mm:ss` from an hour on.
    static func formatted(_ seconds: TimeInterval) -> String {
        let total = Int(max(0, seconds))
        let (hours, minutes, rest) = (total / 3600, total % 3600 / 60, total % 60)
        return hours > 0
            ? String(format: "%d:%02d:%02d", hours, minutes, rest)
            : String(format: "%d:%02d", minutes, rest)
    }
}

/// Which screen takes the audience and which the presenter.
enum DeckPresenterLayout {
    /// With two screens or more the audience gets one that is not `current`
    /// (where the user works) and the presenter stays on `current`; with one
    /// screen the audience takes it and the presenter is an overlay (nil).
    static func plan(screens: [CGRect], current: Int) -> (audience: Int, presenter: Int?) {
        guard screens.count > 1 else { return (0, nil) }
        let here = screens.indices.contains(current) ? current : 0
        let other = screens.indices.first { $0 != here } ?? 0
        return (other, here)
    }
}

@MainActor
@Observable
final class DeckPresenterSession {
    let sessionId: String
    let ref: String
    let title: String
    private(set) var slides: [DeckSlideNotes]
    /// The slide the audience sees; it also takes the keys.
    let audience = DesignPreviewHost()
    /// The presenter's views of the slide shown now and of the next one.
    let current = DesignPreviewHost()
    let upcoming = DesignPreviewHost()
    private(set) var clock: DeckPresenterClock
    /// The presenter overlay over the slide (one screen only).
    var showsOverlay = false
    /// A second screen has the presenter window: no overlay then.
    var hasPresenterWindow = false
    let endpoint: @MainActor () -> DesignPreviewEndpoint?
    /// The presentation ended (Esc, a closed window): the windows go.
    @ObservationIgnored var onEnd: (() -> Void)?
    @ObservationIgnored private var target: DesignPreviewTarget
    @ObservationIgnored private var ended = false
    /// The id of the slide the audience showed before a refresh ("" = unknown or none).
    @ObservationIgnored private var anchorId = ""
    @ObservationIgnored private var reanchorPending = false

    init(
        sessionId: String, ref: String, title: String, slides: [DeckSlideNotes], modifiedAt: Double,
        runtimeInstance: String?, endpoint: @escaping @MainActor () -> DesignPreviewEndpoint?, now: Date = Date()
    ) {
        self.sessionId = sessionId
        self.ref = ref
        self.title = title
        self.slides = slides
        self.endpoint = endpoint
        clock = DeckPresenterClock(startedAt: now)
        target = DesignPreviewTarget(
            sessionId: sessionId, ref: ref, version: nil, modifiedAt: modifiedAt, runtimeInstance: runtimeInstance
        )
        current.cancelsDialogs = true
        upcoming.cancelsDialogs = true
        audience.show(target)
        audience.onDeck = { [weak self] _ in self?.deckReported() }
        syncViews()
    }

    // MARK: Position

    var modifiedAt: Double { target.modifiedAt }
    var hasEnded: Bool { ended }

    /// The deck page was written again: the audience and the previews load it anew (the slide is kept by the host).
    func pageWritten(modifiedAt: Double) {
        guard !ended, modifiedAt != target.modifiedAt else { return }
        target.modifiedAt = modifiedAt
        audience.show(target)
        syncViews()
    }

    var total: Int { audience.deckPosition?.total ?? slides.count }
    var index: Int { audience.deckPosition?.index ?? 0 }
    var currentSlide: DeckSlideNotes? { slides.first { $0.index == index } }
    var nextSlide: DeckSlideNotes? { slides.first { $0.index == index + 1 } }
    var hasNext: Bool { index + 1 < total }

    /// "3 / 12".
    var positionLabel: String { "\(index + 1) / \(max(total, 1))" }

    /// A new slide list (the page changed): the audience stays on the slide with the id it showed, by index
    /// when that slide has no id or is gone.
    func refresh(slides new: [DeckSlideNotes]) {
        guard !new.isEmpty else { return }
        slides = new
        reanchorPending = true
        deckReported()
    }

    private func deckReported() {
        if reanchorPending, audience.deckPosition != nil {
            reanchorPending = false
            if !anchorId.isEmpty, let target = slides.first(where: { $0.slideId == anchorId }), target.index != index {
                audience.goDeck(.goto(target.index))
            } else {
                anchorId = currentSlide?.slideId ?? ""
            }
        } else if !reanchorPending {
            anchorId = currentSlide?.slideId ?? ""
        }
        syncViews()
    }

    /// The presenter's views follow the audience: the current slide and the next one, by address hash (one-based).
    private func syncViews() {
        current.show(viewTarget(slide: index + 1))
        upcoming.show(viewTarget(slide: hasNext ? index + 2 : index + 1))
    }

    private func viewTarget(slide: Int) -> DesignPreviewTarget {
        var next = target
        next.slide = slide
        return next
    }

    // MARK: Keys and commands

    /// Runs a key's action; true when the key was handled.
    @discardableResult
    func perform(_ action: DeckPresenterAction) -> Bool {
        switch action {
        case .go(let command): audience.goDeck(command)
        case .toggleOverlay: if !hasPresenterWindow { showsOverlay.toggle() }
        case .resetTimer: clock.reset()
        case .end: end()
        }
        return true
    }

    /// The key a window received, as an action (nil = not ours).
    func action(keyCode: UInt16, shift: Bool, hasOtherModifiers: Bool) -> DeckPresenterAction? {
        DeckPresenterKey.action(
            keyCode: keyCode, shift: shift, hasOtherModifiers: hasOtherModifiers, lastSlide: total > 0 ? total - 1 : nil
        )
    }

    func end() {
        guard !ended else { return }
        ended = true
        audience.onDeck = nil
        // The windows hold the session and the session its windows' closing: let go of one side.
        let close = onEnd
        onEnd = nil
        close?()
    }
}
