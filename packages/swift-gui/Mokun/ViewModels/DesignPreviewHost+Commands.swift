import MokunGUIKit
import Foundation

/// What the stores ask of the page agent — modes, markers, selection, text and direct editing, keys, styles, deck steps — and the replay after a load.
extension DesignPreviewHost {
    // MARK: Motion (the reads and play / pause: `DesignPreviewHost+Motion.swift`)

    /// Moves the film to `time` (a seek also pauses it); drags pass `final` on release.
    func seekMotion(to time: Double, final: Bool = false) {
        guard var state = motion else { return }
        state.time = min(state.duration, max(0, time))
        state.playing = false
        motion = state
        motionReportedAt = now()
        motionSeeks.request(state.time, final: final) { [weak self] in self?.send(.motionGo(.seek($0))) }
    }

    func adoptMotion(_ reported: DesignMotionState) {
        var state = reported
        // A reloaded film starts over: the reader goes back to where they were.
        if let resume = pendingMotionTime {
            pendingMotionTime = nil
            if resume > state.time, resume <= state.duration {
                state.time = resume
                state.playing = false
                send(.motionGo(.seek(resume)))
            }
        }
        motion = state
        motionReportedAt = now()
    }

    var pausedMotionTime: Double? {
        motion.flatMap { $0.playing || $0.time <= 0 ? nil : $0.time }
    }

    func forgetMotion() {
        motion = nil
        motionSeeks.cancel()
    }

    func setMode(_ next: DesignPreviewMode, sticky: Bool = false) {
        mode = next
        isSticky = sticky && next != .none
        collecting = false
        send(.setMode(next, sticky: isSticky))
    }

    /// The agent's collected selection is gone; whoever shows it drops it.
    func endCollecting() {
        guard collecting else { return }
        collecting = false
        onCollectionEmptied?()
    }

    func setMarkers(_ next: [DesignPreviewMarker]) {
        guard next != markers else { return }
        markers = next
        send(.setMarkers(next))
    }

    func setSelection(_ selector: String?) {
        collecting = false
        if selector != selection || selector == nil { selectionRect = nil }
        selection = selector
        if selector == nil {
            // The gestures belong to a selected element.
            setDirectEdit(false)
        }
        send(.setSelection(selector))
    }

    /// Lets the user type into the element in the page (`nil` ends it); `text` is the draft it shows.
    func setTextEditing(_ next: DesignTextEditing?) {
        guard next != textEditing else { return }
        textEditing = next
        send(.setTextEditing(next))
    }

    /// Turns the page's gestures on the selected element on or off.
    func setDirectEdit(_ enabled: Bool) {
        guard enabled != directEdit else { return }
        directEdit = enabled
        send(.setDirectEdit(enabled))
    }

    /// The owner closes layers on an Esc the page left alone (`onPageEscape`).
    var handlesPageEscape: Bool { onPageEscape != nil }

    /// A zoom chord, typed in the page (the agent) or at the menu's text-size commands. False for an unknown key.
    @discardableResult
    func zoomKey(_ key: String) -> Bool {
        guard let next = zoom.forAgentKey(key, effective: pageZoom) else { return false }
        zoom = next
        return true
    }

    /// A `pageKey` letter: the page mode it names, if any.
    func pageKey(_ letter: String) {
        guard let mode = DesignPageMode.pressed(letter, hasModifiers: false) else { return }
        onPageMode?(mode)
    }

    /// ⌘Z / ⇧⌘Z in the page. False when it is the page's own (the user types in it, or no history is wired):
    /// the web view then leaves the key to the page.
    func historyKey(_ step: DesignHistoryStep) -> Bool {
        guard textEditing == nil, let onHistoryStep else { return false }
        onHistoryStep(step)
        return true
    }

    func setPreviewStyles(_ css: String?) {
        previewCSS = css
        send(.setPreviewStyles(css))
    }

    func setPreviewAttributes(_ attributes: [String: String?]?) {
        guard attributes != previewAttributes else { return }
        previewAttributes = attributes
        send(.setPreviewAttributes(attributes))
    }

    /// Moves a deck page's stage; the agent reports the slide it lands on (`deckPosition`).
    func goDeck(_ command: DesignPreviewDeckCommand) {
        send(.deckGo(command))
    }

    /// Everything the page needs after a load, in one go.
    func replay() {
        send(.setMarkers(markers))
        send(.setPreviewStyles(previewCSS))
        if previewAttributes != nil { send(.setPreviewAttributes(previewAttributes)) }
        send(.setSelection(selection))
        if textEditing != nil { send(.setTextEditing(textEditing)) }
        // The agent forgets the switch with the page.
        if directEdit { send(.setDirectEdit(true)) }
        send(.setMode(mode, sticky: isSticky))
        if let pendingScroll {
            self.pendingScroll = nil
            send(.scrollTo(pendingScroll))
        }
        if let pendingSlide {
            self.pendingSlide = nil
            send(.deckGo(.goto(pendingSlide)))
        }
    }

    func send(_ message: DesignPreviewHostMessage) {
        guard isReady else { return }
        transport?.deliver(message.wireValue)
    }
}
