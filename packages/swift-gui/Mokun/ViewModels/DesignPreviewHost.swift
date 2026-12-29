// DesignPreviewHost.swift
// The native Design preview's state: which page the web view shows (always through the
// runtime's `?view=design` route), the device view and zoom, and the page
// agent's side of the conversation — the select mode, comment markers, the
// selection outline and Edit mode's live styles. Stores set what they want;
// the host replays all of it to the agent after every load, so a reload
// (a new write, a version switch, a restarted web process) keeps the page's
// state and scroll position. A link inside the page's folder opens another
// page in place: the agent's `ready {url}` says which, the host follows it
// (`shown`) and tells the store, which may adopt it as the selected page
// without a second load. The web view (`DesignPreviewWebView`) is the
// transport. Tauri hosts the same agent in an iframe.

import MokunGUIKit
import Foundation
import Observation

/// A deck page's slide as the page agent reported it (zero-based `index`).
struct DesignDeckPosition: Equatable {
    let index: Int
    let total: Int
}

@MainActor
@Observable
final class DesignPreviewHost {
    var target: DesignPreviewTarget?
    /// What the web view shows: the target's page, or the page a link led to.
    /// Pins, select, Edit and Ask in chat act on this page.
    var shown: DesignPreviewShownPage?
    /// The shown page's title as the agent read it.
    var shownTitle: String?
    /// The URL the web view's next load opens (`loadRevision`).
    var loadURL: URL?
    /// Bumped for every load the web view must start.
    var loadRevision = 0
    var device: DesignPreviewDevice = .fit
    var zoom: DesignCanvasZoom = .fit
    /// The preview slot's size in points (set by the view).
    var slotSize: CGSize = .zero
    /// Full screen: the preview takes the whole window and the chat steps aside.
    var isExpanded = false
    /// The page agent answered (`ready`) for the current load.
    var isReady = false
    /// The user opened this viewer: its page takes the keys (arrows, zoom) as soon as it is in a window.
    @ObservationIgnored var wantsFocus = false
    /// What lies over the web view until its page has painted: the drawing desk, or the picture of the page it replaces.
    let paint: DesignPaintGate
    /// Why the current load failed.
    var loadError: String?
    /// The deck page's shown slide as the agent last reported it (nil for any other page).
    var deckPosition: DesignDeckPosition?
    /// The motion page's film as the agent last reported it (nil for any other page).
    var motion: DesignMotionState?
    /// A dialog the page opened (alert / confirm / prompt), waiting for the user.
    var dialog: DesignPreviewDialog?
    /// The page is shown where no dialog can be (a presenter's thumbnail): its
    /// alert closes, a confirm says no, a prompt says nothing — the page's
    /// script never waits on a card nobody sees.
    @ObservationIgnored var cancelsDialogs = false
    /// The export under way for the open design (the save panel through the written file); ends with the project.
    var exportTask: Task<Void, Never>?
    /// Which run `exportTask` is: a run a project change left behind never ends the next one.
    @ObservationIgnored var exportRunId: UUID?

    @ObservationIgnored weak var transport: DesignPreviewTransport?
    /// The user picked an element while a mode was on.
    @ObservationIgnored var onPicked: ((DesignPreviewPick) -> Void)?
    /// A Shift-/Cmd-/Ctrl-click added an element to the selection or took one out: the mode stays on.
    @ObservationIgnored var onCollected: ((DesignPreviewPick) -> Void)?
    /// The collected selection is gone — the user took out the last element, or the page loaded again.
    @ObservationIgnored var onCollectionEmptied: (() -> Void)?
    /// The page took no pick (its element is in a shadow root or an embedded frame); the mode stays on.
    @ObservationIgnored var onPickRefused: ((DesignPreviewPickRefusal) -> Void)?
    /// Esc inside the page while a mode was on.
    @ObservationIgnored var onEscape: (() -> Void)?
    /// A click on empty page area, or Esc with a selection, while the sticky edit mode was on: the mode stays,
    /// the selection is gone.
    @ObservationIgnored var onDeselected: (() -> Void)?
    /// Esc inside the page with no mode on, which the page left alone: the owner closes its innermost layer.
    /// Set, the owner's own Esc stays out of it while the page has the focus (`DesignViewerFocus.pageOwnsEscape`).
    @ObservationIgnored var onPageEscape: (() -> Void)?
    /// A link in the page opened another page of its folder (or left an earlier version).
    @ObservationIgnored var onNavigated: ((DesignPreviewShownPage) -> Void)?
    /// Set on a page of a comparison.
    @ObservationIgnored var compareHooks = DesignCompareHooks()
    /// The deck page's stage moved (or finished loading) — a presenter follows it.
    @ObservationIgnored var onDeck: ((DesignDeckPosition) -> Void)?
    /// The user typed in the element Edit mode edits in place: its selector and text now.
    @ObservationIgnored var onTextEdited: ((String, String, [String]?) -> Void)?
    /// The page's element became editable (`textTyping`): the user types into it.
    @ObservationIgnored var onTyping: ((String) -> Void)?
    /// Enter or Tab ended the typing (`textDone`); the host has already sent `setTextEditing` nil.
    @ObservationIgnored var onTextDone: (() -> Void)?
    /// A direct-manipulation gesture finished on the page; the caller writes it with `editDesignPage`.
    @ObservationIgnored var onDirectEdit: ((DesignDirectEdit) -> Void)?
    /// ⌘Z / ⇧⌘Z reached the page (`historyKey`): the owner steps the page's history.
    @ObservationIgnored var onHistoryStep: ((DesignHistoryStep) -> Void)?
    /// A bare letter reached the page while a pick mode was on (`pageKey`) and named a page mode.
    @ObservationIgnored var onPageMode: ((DesignPageMode) -> Void)?
    @ObservationIgnored var mode: DesignPreviewMode = .none
    /// The mode stays on after a pick (`setMode {sticky}`).
    @ObservationIgnored var isSticky = false
    /// Where the selected element sits in the page's viewport (CSS px) as the agent last reported it,
    /// the selection bar follows it while the page scrolls.
    var selectionRect: DesignPreviewRect?
    @ObservationIgnored var markers: [DesignPreviewMarker] = []
    @ObservationIgnored var selection: String?
    /// The agent holds a selection a Shift-click collected (the mode stayed on after the last pick).
    @ObservationIgnored var collecting = false
    @ObservationIgnored var previewCSS: String?
    @ObservationIgnored var previewAttributes: [String: String?]?
    /// The element the user types into in the page, with the text it shows.
    @ObservationIgnored var textEditing: DesignTextEditing?
    /// The user types into the element of `textEditing` (not merely selected it).
    var isTyping = false
    /// Writes of this client the loaded page already shows (`noteOwnWrite`).
    @ObservationIgnored var ownWrites: [(based: Double, result: Double)] = []
    /// A newer write of the shown page that waits for the typing to end.
    @ObservationIgnored var heldTarget: DesignPreviewTarget?
    /// The rules our own writes saved, which the loaded page's source does not carry.
    @ObservationIgnored var savedCSS: String?
    /// The page's direct-manipulation gestures are on (Edit mode with an element selected).
    @ObservationIgnored var directEdit = false
    @ObservationIgnored var alsoChanged: [String] = []
    /// The page's scroll position as the agent last reported it.
    /// Observed: a tag that follows an element the page scrolled redraws with it.
    var lastScroll: CGPoint = .zero
    @ObservationIgnored var pendingScroll: CGPoint?
    /// The deck slide (zero-based) to show again once a reloaded page is ready.
    @ObservationIgnored var pendingSlide: Int?
    /// When `motion` was reported: a playing film's time runs on from there.
    @ObservationIgnored var motionReportedAt = Date.distantPast
    /// The film time to go back to once a reloaded page reports its film again.
    @ObservationIgnored var pendingMotionTime: Double?
    @ObservationIgnored let motionSeeks = DesignMotionSeekThrottle()
    /// A load this host started has not committed yet: an agent message still
    /// coming from the page before it describes that page, not a link.
    @ObservationIgnored var awaitingCommit = false
    /// When the last load of a draft started, and the newer revision waiting for the throttle.
    @ObservationIgnored var lastDraftLoad: Date?
    @ObservationIgnored var deferredTarget: Task<Void, Never>?
    @ObservationIgnored var now: () -> Date = Date.init
    /// Times the paint moments the Design tab reports; nil where the host's page is not the Design preview.
    @ObservationIgnored weak var moments: DesignMomentClock?
    /// When the current load was handed to the web view (`DesignMomentClock.uptime`).
    @ObservationIgnored var loadOpenedAt: TimeInterval = 0

    init(keepsFrame: Bool = false) { paint = DesignPaintGate(keepsFrame: keepsFrame) }

    var display: DesignPreviewDisplay { display(in: slotSize) }

    /// The display for a slot the caller measured in its own layout pass.
    func display(in slot: CGSize) -> DesignPreviewDisplay { .resolve(slot: slot, device: device, zoom: zoom) }

    var hasSlot: Bool { slotSize.width > 0 && slotSize.height > 0 }

    /// The page zoom the menu and ⌘+ / ⌘− step from, once the slot has a size.
    var pageZoom: Double? { hasSlot ? display.scale : nil }

    /// How large the page is drawn (the bar's "Fit · 64%"), once the slot has a size;
    /// a deck page's stage scales itself to the viewport on top of the page zoom.
    var shownZoom: Double? { hasSlot ? display.shownScale(deck: deckPosition != nil) : nil }

    // MARK: What shows

    var shownRef: String? { shown?.ref }

    /// Shows `next`. A new write or another version of the same page keeps the
    /// reader's place; another page starts at the top with no selection.
    /// What is already on screen never loads again: the store adopting a page
    /// a link opened, and — while a link led away from the selected page — that
    /// page's own writes or the end of an earlier version, leave the view alone.
    func show(_ next: DesignPreviewTarget?) {
        guard next != target else {
            deferredTarget?.cancel()
            return
        }
        // A draft revision waits for its load (and the draft throttle) from the moment it arrives.
        if let next, next.draftRevision != nil {
            moments?.begin(
                .draftPainted, sessionId: next.sessionId, scope: next.ref,
                variant: target?.draftRevision == nil ? "first" : "revision", coalesce: true
            )
        }
        if let previous = target, let next,
           let wait = DesignDraftPreview.deferral(from: previous, to: next, lastLoad: lastDraftLoad, now: now()) {
            deferredTarget?.cancel()
            deferredTarget = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled, let self else { return }
                self.deferredTarget = nil
                self.apply(next)
            }
            return
        }
        deferredTarget?.cancel()
        deferredTarget = nil
        apply(next)
    }

    func apply(_ next: DesignPreviewTarget?) {
        if let next, takesWithoutLoad(next) { return }
        let previous = target
        target = next
        guard let next else {
            open(nil, keepPlace: false)
            return
        }
        let page = DesignPreviewShownPage(ref: next.ref, version: next.version)
        let sameChat = previous?.sessionId == next.sessionId
        let restarted = previous?.runtimeInstance != next.runtimeInstance
        if sameChat, let shown, let previous {
            let followedLink = shown == page && (previous.ref != next.ref || previous.version != next.version)
            let linkedAway = shown.ref != previous.ref && next.ref == previous.ref && next.version == nil
            if followedLink && !restarted { return }
            if linkedAway {
                if restarted { reload() }
                return
            }
        }
        open(page, keepPlace: sameChat && shown?.ref == next.ref)
    }

    /// The address of `page` for the web view: the opened page carries the
    /// draft revision and the slide the target names, a page a link led to never.
    func url(of page: DesignPreviewShownPage) -> URL? {
        guard let target else { return nil }
        let opened = page.ref == target.ref
        return DesignPreviewRoute.pageURL(
            sessionId: target.sessionId, ref: page.ref, version: page.version,
            draftRevision: opened ? target.draftRevision : nil, slide: opened ? target.slide : nil
        )
    }

    /// The selected page again while a link led away from it (the user picked it).
    func returnToTarget() {
        guard let target, shown?.ref != target.ref else { return }
        open(DesignPreviewShownPage(ref: target.ref, version: target.version), keepPlace: false)
    }

    /// The folder the shown page may reach: the opened page's.
    var allowedFolder: String? {
        target?.url.flatMap(DesignPreviewRoute.folderPrefix(of:))
    }

    /// A design project opened or closed: nothing carries over.
    func reset() {
        exportTask?.cancel()
        exportTask = nil
        exportRunId = nil
        deferredTarget?.cancel()
        deferredTarget = nil
        lastDraftLoad = nil
        deckPosition = nil
        forgetMotion()
        pendingMotionTime = nil
        previewAttributes = nil
        textEditing = nil
        forgetWrites()
        directEdit = false
        pendingSlide = nil
        target = nil
        shown = nil
        shownTitle = nil
        loadURL = nil
        device = .fit
        zoom = .fit
        isExpanded = false
        mode = .none
        isSticky = false
        markers = []
        selection = nil
        selectionRect = nil
        previewCSS = nil
        lastScroll = .zero
        pendingScroll = nil
        awaitingCommit = false
        collecting = false
        dismissDialog()
        isReady = false
        paint.reset()
        loadError = nil
        wantsFocus = false
    }

    /// The user opened the viewer (not a page that arrived on its own): its page gets the keyboard.
    func requestFocus() {
        wantsFocus = true
        claimFocus()
    }

    /// Hands the keyboard to the page when a focus request waits and the web view can take it.
    func claimFocus() {
        guard wantsFocus, transport?.focusPage() == true else { return }
        wantsFocus = false
    }

    func open(_ page: DesignPreviewShownPage?, keepPlace: Bool) {
        if keepPlace {
            pendingScroll = lastScroll
            pendingSlide = pendingSlide ?? deckPosition?.index
            pendingMotionTime = pausedMotionTime
        } else {
            pendingScroll = nil
            pendingSlide = nil
            pendingMotionTime = nil
            lastScroll = .zero
            selection = nil
            textEditing = nil
            previewCSS = nil
            previewAttributes = nil
        }
        shown = page
        shownTitle = nil
        loadURL = page.flatMap(url(of:))
        if target?.draftRevision != nil { lastDraftLoad = now() }
        beginLoad()
    }

    func beginLoad() {
        // A dialog belongs to the page this load replaces.
        dismissDialog()
        paint.begin(revision: loadRevision + 1, transport: transport) { [weak self] in self?.loadRevision == $0 }
        isReady = false
        loadError = nil
        deckPosition = nil
        forgetMotion()
        forgetWrites()
        awaitingCommit = true
        loadOpenedAt = DesignMomentClock.uptime()
        loadRevision += 1
    }

    /// The web view committed a navigation (the load this host started, or a link).
    func didCommitLoad() {
        awaitingCommit = false
    }

    /// The web view finished a load (with or without the agent).
    func didFinishLoad() {
        claimFocus()
        paint.finish(revision: loadRevision, transport: transport, isReady: { [weak self] in self?.isReady == true }) { [weak self] in
            self?.loadRevision == $0
        }
    }

    /// The web view could not load the page.
    func loadFailed(_ reason: String) {
        isReady = false
        loadError = reason
        paint.fail()
    }

    // MARK: Page dialogs

    /// The page opened a dialog; one still up is cancelled (WebKit asks one at a time).
    /// A host nobody can answer on gives it the Cancel answer at once (`cancelsDialogs`).
    func present(_ next: DesignPreviewDialog) {
        guard !cancelsDialogs else {
            next.dismiss()
            return
        }
        dialog?.dismiss()
        dialog = next
    }

    /// The dialog's sheet closed. A button answered already; otherwise (Esc)
    /// it counts as Cancel — after the button's own action, which runs once
    /// the card has asked to close.
    func closeDialog() {
        guard let closing = dialog else { return }
        dialog = nil
        Task { @MainActor in closing.dismiss() }
    }

    /// Cancels the dialog now (the page goes away).
    func dismissDialog() {
        let closing = dialog
        dialog = nil
        closing?.dismiss()
    }

    // MARK: Device + zoom

    /// A switch between touch and desktop devices reloads: the page reads its user agent once.
    func setDevice(_ id: String) {
        let next = DesignPreviewDevice.named(id)
        guard next != device else { return }
        let reloads = next.mobile != device.mobile
        device = next
        if reloads { reload() }
    }

    func setZoom(_ next: DesignCanvasZoom) {
        zoom = next
    }
}
