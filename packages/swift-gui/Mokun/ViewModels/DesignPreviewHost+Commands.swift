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
        if selector != selection || selector == nil {
            selectionRect = nil
            // The outlines belong to the selection they were drawn for.
            alsoChanged = []
        }
        selection = selector
        if selector == nil {
            // The gestures belong to a selected element.
            setDirectEdit(false)
        }
        send(.setSelection(selector))
    }

    func setAlsoChanged(_ selectors: [String]) {
        guard selectors != alsoChanged else { return }
        alsoChanged = selectors
        send(.setAlsoChanged(selectors))
    }

    /// Lets the user type into the element in the page (`nil` ends it); `text` is the draft it shows.
    func setTextEditing(_ next: DesignTextEditing?) {
        guard next != textEditing else { return }
        let ends = next?.selector != textEditing?.selector
        textEditing = next
        send(.setTextEditing(next))
        if ends { endTyping() }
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
        if let zoom = compareHooks.zoomKey { return zoom(key) }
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
        guard !isTyping, let onHistoryStep else { return false }
        onHistoryStep(step)
        return true
    }

    /// The unsaved look; nil falls back to what our own writes saved (`noteSavedStyles`).
    func setPreviewStyles(_ css: String?) {
        previewCSS = css
        send(.setPreviewStyles(css ?? savedCSS))
    }

    func setPreviewAttributes(_ attributes: [String: String?]?) {
        guard attributes != previewAttributes else { return }
        previewAttributes = attributes
        send(.setPreviewAttributes(attributes))
    }

    /// Loads the shown page again where the reader is (`slide`: on that deck slide instead).
    func reload(slide: Int? = nil) {
        guard target != nil, let shown else { return }
        if let heldTarget { target = heldTarget }
        pendingScroll = lastScroll
        pendingSlide = slide ?? pendingSlide ?? deckPosition?.index
        pendingMotionTime = pausedMotionTime
        loadURL = url(of: shown)
        beginLoad()
    }

    /// Moves a deck page's stage; the agent reports the slide it lands on (`deckPosition`).
    /// A slide asked for while the page loads is the one the load comes back to.
    func goDeck(_ command: DesignPreviewDeckCommand) {
        if !isReady, case .goto(let index) = command {
            pendingSlide = index
            return
        }
        send(.deckGo(command))
    }

    /// Everything the page needs after a load, in one go.
    func replay() {
        send(.setMarkers(markers))
        send(.setPreviewStyles(previewCSS ?? savedCSS))
        if previewAttributes != nil { send(.setPreviewAttributes(previewAttributes)) }
        send(.setSelection(selection))
        // After the selection: the outlines belong to it.
        if !alsoChanged.isEmpty { send(.setAlsoChanged(alsoChanged)) }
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

/// Which new writes of the shown page need a load. A load throws the page's own state away (the text being
/// typed, the screen a prototype is on, what hangs beside an element), so a write this client made and the
/// page already shows is only recorded, and another writer's waits until the user has finished typing.
extension DesignPreviewHost {
    /// `page` was written on top of the file stamped `based`, and now is stamped `result`.
    func noteOwnWrite(_ page: DesignActionTarget, based: Double?, result: Double) {
        guard isShowing(page), let based else { return }
        ownWrites.append((based, result))
    }

    /// The rules the page's saved block has after our write; shown until a load brings the file.
    func noteSavedStyles(_ css: String?, of page: DesignActionTarget) {
        guard let css, isShowing(page) else { return }
        savedCSS = css
        if previewCSS == nil { send(.setPreviewStyles(css)) }
    }

    /// A load brings the file: what was drawn over the old one and what waited for it is done with.
    func forgetWrites() {
        isTyping = false
        heldTarget = nil
        ownWrites = []
        savedCSS = nil
    }

    /// True when `next` is recorded or held instead of loaded.
    func takesWithoutLoad(_ next: DesignPreviewTarget) -> Bool {
        guard let previous = target, next != previous, isReady, !awaitingCommit, next.isNewWrite(of: previous),
              shown == DesignPreviewShownPage(ref: next.ref, version: next.version) else { return false }
        if isDrawn(upTo: next.modifiedAt, from: previous.modifiedAt) {
            target = next
            heldTarget = nil
            ownWrites.removeAll { $0.result <= next.modifiedAt }
            return true
        }
        guard isTyping else { return false }
        heldTarget = next
        return true
    }

    /// The typing ended: the write that waited for it loads now.
    func endTyping() {
        isTyping = false
        guard let held = heldTarget else { return }
        heldTarget = nil
        apply(held)
    }

    private func isShowing(_ page: DesignActionTarget) -> Bool {
        target?.sessionId == page.sessionId && shown?.ref == page.ref
    }

    /// Whether our own writes alone lead from the loaded file to the one stamped `stamp`.
    private func isDrawn(upTo stamp: Double, from loaded: Double) -> Bool {
        // The same file time, as the listing and a write's answer report it, in milliseconds.
        let tolerance = 1.0
        var reached = loaded
        for write in ownWrites where write.based <= reached + tolerance { reached = max(reached, write.result) }
        return abs(reached - stamp) < tolerance
    }
}
