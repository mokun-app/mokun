// DesignElementJob.swift
// Mokun at work on an element: a one-sentence change (`DesignQuickEditStore`) shows a tag where the selection
// bar sits — "Mokun is changing …" while the request is open, "Changed by Mokun" once the lane wrote it.
// A request the runtime handed to the chat as an ordinary turn keeps the tag until that turn ends. The tag is
// tied to the selector the client sent; all of this is pure state, the views only draw it.

import CoreGraphics
import Foundation

/// What a sentence acts on, as the client sent it.
struct DesignJobSubject: Equatable {
    /// The picked element's selector first; a collected selection names its primary.
    var selectors: [String] = []
    /// What the tag calls it.
    var name = ""
    /// Where the element was when the sentence went out, CSS px in the page's viewport.
    var rect: DesignPreviewRect?
    /// The page's scroll when `rect` was read.
    var scroll: CGPoint = .zero

    init(selectors: [String] = [], name: String = "", rect: DesignPreviewRect? = nil, scroll: CGPoint = .zero) {
        self.selectors = selectors
        self.name = name
        self.rect = rect
        self.scroll = scroll
    }

    init(pick: DesignPreviewPick, scroll: CGPoint) {
        let count = pick.selection.count
        let element = DesignElementName.title(pick.label)
        self.init(
            selectors: [pick.selector],
            name: count > 1 ? String(localized: "\(count) elements") : (element.isEmpty ? String(localized: "Element") : element),
            // A collection has no one box; its tag sits along the page's bottom like its bar.
            rect: count > 1 ? nil : pick.rect,
            scroll: scroll
        )
    }
}

/// What the tag says and offers.
enum DesignElementTag: Equatable {
    /// "Mokun is changing …" with Cancel.
    case working(name: String)
    /// "Changed by Mokun" with View before and Undo; `runId` is the run that wrote the change.
    case changed(runId: String)

    var text: String {
        switch self {
        case .working(let name): String(localized: "Mokun is changing \(name)…")
        case .changed: String(localized: "Changed by Mokun")
        }
    }
}

struct DesignElementJob: Equatable, Identifiable {
    enum Phase: Equatable {
        /// The request is open; Cancel aborts it.
        case running
        /// The sentence went on as a chat turn; the chat's own stop ends it.
        case turn
        /// The lane wrote it as the run `runId`.
        case changed(runId: String)
    }

    let id: String
    let subject: DesignJobSubject
    var phase: Phase = .running

    var tag: DesignElementTag {
        switch phase {
        case .running, .turn: .working(name: subject.name)
        case .changed(let runId): .changed(runId: runId)
        }
    }

    func covers(_ selector: String) -> Bool { subject.selectors.contains(selector) }

    /// The element's box now: where it was, moved by what the page scrolled since.
    func rect(scrolledTo scroll: CGPoint) -> DesignPreviewRect? {
        guard let rect = subject.rect else { return nil }
        return DesignPreviewRect(
            x: rect.x + subject.scroll.x - scroll.x, y: rect.y + subject.scroll.y - scroll.y,
            width: rect.width, height: rect.height
        )
    }
}

/// The jobs of one surface, newest last. Several run side by side; a "changed" tag stays until the user's next
/// click on the page or pick.
struct DesignElementJobs: Equatable {
    private(set) var all: [DesignElementJob] = []

    var hasRunning: Bool { all.contains { $0.phase == .running } }

    func job(id: String) -> DesignElementJob? { all.first { $0.id == id } }

    func job(covering selector: String) -> DesignElementJob? { all.last { $0.covers(selector) } }

    mutating func start(_ job: DesignElementJob) {
        // One tag per element: a newer sentence replaces the earlier "changed" tag of the same one.
        all.removeAll { old in
            if case .changed = old.phase { return job.subject.selectors.contains { old.covers($0) } }
            return false
        }
        all.append(job)
    }

    /// The request is over without a change or turn (cancelled or failed): the bar is back.
    mutating func finish(_ id: String) {
        all.removeAll { $0.id == id }
    }

    /// The request ended without a change or a turn (refused, or unwound by a page change): the tag of a running one goes.
    mutating func finishIfRunning(_ id: String) {
        all.removeAll { $0.id == id && $0.phase == .running }
    }

    /// The lane wrote it. A runtime that names no run leaves no tag to offer View before or Undo on.
    mutating func applied(_ id: String, runId: String?) {
        guard let index = all.firstIndex(where: { $0.id == id }) else { return }
        guard let runId, !runId.isEmpty else {
            all.remove(at: index)
            return
        }
        all[index].phase = .changed(runId: runId)
    }

    /// The sentence went on as a chat turn.
    mutating func handedToChat(_ id: String) {
        guard let index = all.firstIndex(where: { $0.id == id }) else { return }
        all[index].phase = .turn
    }

    /// The chat's turn ended: its tags go; there is no "changed" tag for a turn (History shows what it did).
    mutating func turnEnded() {
        all.removeAll { $0.phase == .turn }
    }

    mutating func dismissChanged() {
        all.removeAll { if case .changed = $0.phase { true } else { false } }
    }
}

/// Follows one chat turn the client started (a sentence that fell back, notes handed to Mokun): it ends when
/// the chat stops generating after having generated, so a turn that has not begun yet does not end it.
struct DesignTurnWatch: Equatable {
    private(set) var isArmed = false
    private var started = false

    /// `chatRunning`: the chat is generating right now (the turn may already have begun).
    mutating func arm(chatRunning: Bool) {
        isArmed = true
        started = chatRunning
    }

    /// Feeds the chat's generating flag; true once, when the armed turn is over.
    mutating func observe(_ running: Bool) -> Bool {
        guard isArmed else { return false }
        if running {
            started = true
            return false
        }
        guard started else { return false }
        isArmed = false
        started = false
        return true
    }

    mutating func disarm() {
        isArmed = false
        started = false
    }
}
