// DesignDirectEditor.swift
// Direct manipulation on the page: in Edit mode with an element selected, the page agent
// lets the user drag the element among its siblings, pull spacing and size
// handles, and align several elements. It shows the result by itself while the
// pointer is down and, on release, sends ONE `directEdit` with the exact `edit`
// of `editDesignPage`. This writes it (checkpointed, one undoable change), shows
// the saved rules (`setPreviewStyles` also drops the agent's own gesture
// preview) and, after a reorder, keeps the moved element selected under its new
// selector. A refusal (stale included) loads the page again and says why — the
// agent's drawing is not the page. Gestures are written one after the other.
// Mirrors Tauri `app/use-design-direct-edit.ts`.

import Foundation
import Observation

extension DesignPinAnchor {
    /// The same element under another selector (a reorder renumbers `:nth-of-type`).
    func moved(to selector: String) -> DesignPinAnchor {
        DesignPinAnchor(selector: selector, label: label, rect: rect, viewportWidth: viewportWidth, viewportHeight: viewportHeight)
    }
}

extension DesignEditTarget {
    func moved(to selector: String) -> DesignEditTarget {
        DesignEditTarget(anchor: anchor.moved(to: selector), text: text, style: style, runs: runs, image: image?.retargeted(from: anchor.selector, to: selector))
    }
}

extension DesignPreviewPick {
    /// The same pick after the element moved: its selector, in the pick and in the elements it names.
    func moved(to selector: String) -> DesignPreviewPick {
        func retargeted(_ element: [String: Any]) -> [String: Any] {
            element["selector"] == nil ? element : element.merging(["selector": selector]) { _, new in new }
        }
        var next = DesignPreviewPick(
            purpose: purpose, element: retargeted(element), selector: selector, label: label, text: text, style: style
        )
        next.elements = elements.isEmpty ? [] : [retargeted(elements[0])] + elements.dropFirst()
        next.collecting = collecting
        next.runs = runs
        next.image = image?.retargeted(from: self.selector, to: selector)
        return next
    }
}

@MainActor
@Observable
final class DesignDirectEditor {
    /// Why the last gesture was not saved (the page was loaded again).
    private(set) var error: String?

    @ObservationIgnored weak var client: (any DesignRefineClient)?
    @ObservationIgnored weak var preview: DesignPreviewHost?
    @ObservationIgnored weak var edits: DesignEditStore?
    @ObservationIgnored weak var select: DesignSelectStore?
    /// Times a gesture from its end until the preview shows the written page (`edit_painted`); nil: not timed.
    @ObservationIgnored weak var moments: DesignMomentClock?
    @ObservationIgnored private var queue: [(gesture: DesignDirectEdit, timing: DesignMomentTicket?, written: (@MainActor () -> Void)?)] = []
    /// A gesture is being written or waits to be.
    private(set) var isWriting = false

    /// A finished gesture from the page. `written` runs once the runtime saved it — for an edit the
    /// page did not draw itself (the slide strip's reorder), which still has to load the written page.
    func apply(_ gesture: DesignDirectEdit, written: (@MainActor () -> Void)? = nil) {
        let timing = edits?.page.flatMap { page in
            moments?.begin(.editPainted, sessionId: page.sessionId, scope: page.ref, variant: gesture.edit["kind"] as? String)
        }
        queue.append((gesture, timing, written))
        guard !isWriting else { return }
        isWriting = true
        Task { [weak self] in await self?.drain() }
    }

    func clearError() {
        error = nil
    }

    /// A page change: gestures not yet written belong to a page that is gone.
    func reset() {
        queue.forEach { $0.timing?.drop() }
        queue = []
        error = nil
    }

    private func drain() async {
        while !queue.isEmpty {
            let next = queue.removeFirst()
            let saved = await write(next.gesture, timing: next.timing, then: next.written)
            // The gestures behind a refused one were made on the page as it was.
            if !saved {
                queue.forEach { $0.timing?.drop() }
                queue = []
            }
        }
        isWriting = false
    }

    /// False when the write failed and the page was loaded again.
    private func write(_ gesture: DesignDirectEdit, timing: DesignMomentTicket?, then written: (@MainActor () -> Void)?) async -> Bool {
        guard let edits, let client, let page = edits.page else {
            timing?.drop()
            return true
        }
        error = nil
        let based = edits.writeBaseline()
        do {
            let answer = try await client.editDesignPage(
                ref: page.ref, edit: .direct(gesture), preview: false,
                expectedModifiedAtMs: based, sessionId: page.sessionId
            )
            guard edits.page == page else {
                timing?.drop()
                return true
            }
            if let stamp = answer.modifiedAtMs { edits.noteWritten(stamp) }
            if let css = answer.css {
                preview?.noteSavedStyles(css, of: page)
                // The saved rules replace the gesture's own unsaved look.
                preview?.setPreviewStyles(nil)
            }
            // A change the page did not draw itself (`written`) still has to load.
            if written == nil, let stamp = answer.modifiedAtMs, DesignEditRequest.direct(gesture).isDrawnByPage(answer) {
                preview?.noteOwnWrite(page, based: based, result: stamp)
            }
            if let selector = gesture.selection.first {
                preview?.setSelection(selector)
                select?.follow(movedTo: selector)
            } else if answer.css != nil {
                edits.reapplyDraftPreview()
            }
            written?()
            return true
        } catch {
            guard edits.page == page else {
                timing?.drop()
                return false
            }
            timing?.failed()
            self.error = DesignEditStore.saveMessage(error)
            preview?.reload()
            return false
        }
    }
}
