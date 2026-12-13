import AppKit

/// Pure decisions of the scroll anchor plane. Coordinates are document-top
/// terms (0 = top of the document, y grows downward), so flipped and unflipped
/// clips read the same.
///
/// The NSClipView is anchored to the document top: anything above the clip
/// that changes height (a row mounting with its measured height, a spacer
/// rebuilt from measurements, an older page prepended) moves the content under
/// it. The anchor names what must stay still — the tail, or one row at a fixed
/// offset below the clip top — and `ChatScrollAnchorRegistry` scrolls the clip
/// to keep it there.
enum ChatScrollAnchoring {
    enum Anchor: Equatable {
        case tail
        case row(id: String, offsetFromClipTop: CGFloat)
    }

    struct RowRect: Equatable {
        let id: String
        let top: CGFloat
        let bottom: CGFloat
    }

    /// Below this a correction would only fight sub-pixel rounding.
    static let correctionTolerance: CGFloat = 0.5

    static func documentTop(of rect: CGRect, documentHeight: CGFloat, isFlipped: Bool) -> CGFloat {
        isFlipped ? rect.minY : documentHeight - rect.maxY
    }

    /// Inverse of `ChatRenderState.documentTopScrollOffset` for the clip origin.
    static func clipOriginY(
        documentTop: CGFloat,
        visibleHeight: CGFloat,
        documentHeight: CGFloat,
        isFlipped: Bool
    ) -> CGFloat {
        isFlipped ? documentTop : documentHeight - max(0, visibleHeight) - documentTop
    }

    static func maxClipTop(visibleHeight: CGFloat, documentHeight: CGFloat) -> CGFloat {
        max(0, documentHeight - max(0, visibleHeight))
    }

    static func isAtTail(
        clipTop: CGFloat,
        visibleHeight: CGFloat,
        documentHeight: CGFloat,
        tailThreshold: CGFloat
    ) -> Bool {
        maxClipTop(visibleHeight: visibleHeight, documentHeight: documentHeight) - clipTop <= tailThreshold
    }

    /// The tail while the view's intent is to follow the latest, however far the
    /// clip currently sits from it (an animated scroll that landed short is not
    /// a reading position). Browsing: the tail while the clip sits within
    /// `tailThreshold` of the bottom; otherwise the first row whose bottom edge
    /// is below the clip top (its offset is positive when the clip sits over a
    /// spacer above it). With every row above the clip, the last one holds the
    /// position; no rows, no anchor.
    static func pickAnchor(
        rows: @autoclosure () -> [RowRect],
        clipTop: CGFloat,
        visibleHeight: CGFloat,
        documentHeight: CGFloat,
        tailThreshold: CGFloat,
        followTail: Bool
    ) -> Anchor? {
        if followTail { return .tail }
        if isAtTail(
            clipTop: clipTop,
            visibleHeight: visibleHeight,
            documentHeight: documentHeight,
            tailThreshold: tailThreshold
        ) {
            return .tail
        }
        var firstBelow: RowRect?
        var last: RowRect?
        for row in rows() {
            if row.bottom > clipTop, row.top < (firstBelow?.top ?? CGFloat.infinity) {
                firstBelow = row
            }
            if row.top > (last?.top ?? -CGFloat.infinity) {
                last = row
            }
        }
        guard let row = firstBelow ?? last else { return nil }
        return .row(id: row.id, offsetFromClipTop: row.top - clipTop)
    }

    /// Clip top that keeps the anchor stationary, clamped to the scrollable
    /// range. Nil when a row anchor's row is not mounted.
    static func stationaryClipTop(
        for anchor: Anchor,
        rowTop: CGFloat?,
        visibleHeight: CGFloat,
        documentHeight: CGFloat
    ) -> CGFloat? {
        let maxTop = maxClipTop(visibleHeight: visibleHeight, documentHeight: documentHeight)
        switch anchor {
        case .tail:
            return maxTop
        case .row(_, let offset):
            guard let rowTop else { return nil }
            return min(maxTop, max(0, rowTop - offset))
        }
    }

    static func needsCorrection(currentClipTop: CGFloat, targetClipTop: CGFloat) -> Bool {
        abs(targetClipTop - currentClipTop) > correctionTolerance
    }

    /// A user scroll or `scrollTo` moves the clip without changing the document
    /// height. A height that moved since the last check means the clip was
    /// clamped after a resize — that is not a new reading position.
    static func shouldRepick(
        documentHeight: CGFloat,
        lastSeenDocumentHeight: CGFloat?,
        isApplyingCorrection: Bool
    ) -> Bool {
        guard !isApplyingCorrection else { return false }
        guard let lastSeenDocumentHeight else { return true }
        return abs(documentHeight - lastSeenDocumentHeight) < correctionTolerance
    }

    // MARK: Jump

    /// Where the slice's height table puts a row right now
    /// (`ChatRenderState.rowTopDistanceFromBottom`).
    struct JumpEstimate: Equatable {
        let distanceFromBottom: CGFloat
        let rowHeight: CGFloat
    }

    /// A request to bring one row to a reading position. The estimate is read
    /// again on every check: rows mounting between the clip and the target
    /// replace estimated heights with measured ones, which moves the target in
    /// the table. The registry replaces the estimate with the mounted row's
    /// geometry once it lands.
    struct Jump {
        let rowId: String
        let estimate: @MainActor () -> JumpEstimate
    }

    /// Clears the transcript's top fade; the room a tall row keeps above it.
    static let jumpTopMargin: CGFloat = 40
    /// Layout passes at a steady aim that mounted or unmounted rows without the
    /// target among them; the slice is pure geometry, so after this many it
    /// does not contain it.
    static let jumpPassesWithoutRow = 3

    /// A row that fits with `jumpTopMargin` to spare on both sides is centred in
    /// the clip; a taller one starts `jumpTopMargin` below the clip top.
    static func jumpOffsetFromClipTop(rowHeight: CGFloat, visibleHeight: CGFloat) -> CGFloat {
        let room = visibleHeight - rowHeight
        return room >= 2 * jumpTopMargin ? room / 2 : jumpTopMargin
    }

    /// Where the clip goes before the row is mounted: the placement the table
    /// estimates, clamped to the scrollable range.
    static func estimatedJumpClipTop(
        _ estimate: JumpEstimate,
        visibleHeight: CGFloat,
        documentHeight: CGFloat
    ) -> CGFloat {
        let offset = jumpOffsetFromClipTop(rowHeight: estimate.rowHeight, visibleHeight: visibleHeight)
        let top = documentHeight - estimate.distanceFromBottom - offset
        return min(maxClipTop(visibleHeight: visibleHeight, documentHeight: documentHeight), max(0, top))
    }
}

/// Keeps the transcript clip stationary against its anchor. Mounted rows
/// register a probe view; the registry watches the clip bounds and the
/// document frame and re-checks synchronously on every probe or document
/// change, plus once before the run loop sleeps (just ahead of the Core
/// Animation commit) so a dirty check lands in the frame that caused it.
///
/// `followTail` is the view's intent (the same transitions as
/// `ChatView.userHasScrolledUp`): while it holds, the anchor is the tail
/// whatever the geometry says, so a scroll that landed short is pulled to the
/// end instead of being adopted as a reading position.
///
/// A jump to a row is the one intent that scrolls to a row that is not mounted:
/// the clip goes to the table's estimate (re-read while rows mount and replace
/// estimated heights), the slice mounts the rows around it, and when the
/// target's probe registers the row becomes the anchor, placed exactly and held
/// while measured heights replace estimates. The caller has paused following
/// first (`ChatView.setUserHasScrolledUp`).
@MainActor
final class ChatScrollAnchorRegistry {
    /// Run-loop order just below the Core Animation commit observer (2_000_000).
    private static let flushOrder: CFIndex = 1_999_000
    private static let maxFlushPasses = 4
    /// A programmatic scroll to the end animates for at most `standard`'s
    /// length; a clip still short of the tail once it has been quiet that long
    /// has landed short, so it is settled onto the tail.
    private static let settleQuietWindow = Duration.seconds(MokunMotion.standardDuration)

    var tailThreshold: CGFloat
    /// Receives every probe's measured height (the row height cache owner).
    var rowHeightSink: (@MainActor (String, CGFloat) -> Void)?
    private(set) var anchor: ChatScrollAnchoring.Anchor?
    /// Every assignment re-asserts the intent, also an unchanged one (session
    /// open pins the tail through the next layout).
    var followTail = true {
        didSet {
            settleTask?.cancel()
            settleTask = nil
            if followTail {
                pendingJump = nil
                adoptNextClipMove = false
                anchor = .tail
                dirty = true
                check()
            } else if oldValue {
                anchor = nil
                dirty = true
            }
        }
    }

    private struct WeakProbe {
        weak var view: NSView?
    }

    private struct Geometry {
        let clipView: NSClipView
        let documentView: NSView
        let documentHeight: CGFloat
        let visibleHeight: CGFloat
        let clipTop: CGFloat
        let isFlipped: Bool
    }

    private struct PendingJump {
        let jump: ChatScrollAnchoring.Jump
        let finish: (@MainActor () -> Void)?
        /// The clip was re-aimed since the last layout pass ended.
        var aimedThisPass = false
        var sliceChanged = false
        var passesWithoutRow = 0
    }

    private var probes: [String: WeakProbe] = [:]
    private weak var scrollView: NSScrollView?
    private weak var observedDocument: NSView?
    private var observation: ChatClipObservation?
    private var lastSeenDocumentHeight: CGFloat?
    private var isApplyingCorrection = false
    private var pendingJump: PendingJump?
    /// The next clip move is a new reading position even when the document
    /// height moved with it (the hop inside a landed row).
    private var adoptNextClipMove = false
    private var dirty = false
    private var settleTask: Task<Void, Never>?
    // Invalidated in the nonisolated deinit.
    nonisolated(unsafe) private var runLoopObserver: CFRunLoopObserver?

    init(tailThreshold: CGFloat = ChatRenderState.followTailThreshold) {
        self.tailThreshold = tailThreshold
    }

    deinit {
        if let runLoopObserver {
            CFRunLoopObserverInvalidate(runLoopObserver)
        }
    }

    // MARK: Probe lifecycle

    func register(rowId: String, view: NSView) {
        probes[rowId] = WeakProbe(view: view)
        pendingJump?.sliceChanged = true
        attachIfNeeded(from: view)
        noteLayoutChanged()
    }

    func unregister(rowId: String, view: NSView) {
        guard let entry = probes[rowId], entry.view == nil || entry.view === view else { return }
        probes[rowId] = nil
        pendingJump?.sliceChanged = true
        if case .row(let id, _) = anchor, id == rowId {
            anchor = nil
        }
        dirty = true
    }

    // MARK: Jump

    /// Scrolls to the estimate (no animation: a new reading position, not a
    /// correction) and holds the jump as the pending intent until the row's
    /// probe registers, re-aiming whenever the estimate or the document moves.
    /// `finish` runs once, in a later run-loop turn, when the row has landed —
    /// or when the slice proved not to contain it — with the anchor released so
    /// a scroll inside the row is adopted, not undone.
    func jump(to jump: ChatScrollAnchoring.Jump, finish: (@MainActor () -> Void)? = nil) {
        adoptNextClipMove = false
        anchor = nil
        pendingJump = PendingJump(jump: jump, finish: finish)
        dirty = true
        check()
    }

    /// A user scroll, a session reset or a newer intent ends the jump without `finish`.
    func cancelJump() {
        pendingJump = nil
    }

    var hasPendingJump: Bool { pendingJump != nil }

    func noteRowHeight(_ rowId: String, _ height: CGFloat) {
        rowHeightSink?(rowId, height)
    }

    func noteLayoutChanged() {
        guard !isApplyingCorrection else { return }
        dirty = true
        check()
    }

    // MARK: Observation

    private func attachIfNeeded(from view: NSView) {
        guard let found = view.enclosingScrollView else { return }
        if found === scrollView, found.documentView === observedDocument { return }
        scrollView = found
        observedDocument = found.documentView
        lastSeenDocumentHeight = nil
        observation = ChatClipObservation(
            scrollView: found,
            queue: nil,
            onBoundsChange: { [weak self] in self?.clipBoundsChanged() },
            onFrameChange: { [weak self] in self?.noteLayoutChanged() },
            onLiveScrollStart: { [weak self] in self?.cancelJump() }
        )
        installRunLoopObserver()
    }

    private func installRunLoopObserver() {
        guard runLoopObserver == nil else { return }
        let observer = CFRunLoopObserverCreateWithHandler(
            kCFAllocatorDefault,
            CFRunLoopActivity.beforeWaiting.rawValue,
            true,
            Self.flushOrder
        ) { [weak self] _, _ in
            MainActor.assumeIsolated { self?.flushIfDirty() }
        }
        CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
        runLoopObserver = observer
    }

    private func flushIfDirty() {
        guard dirty else { return }
        dirty = false
        var passes = 0
        while check(), passes < Self.maxFlushPasses {
            passes += 1
        }
        noteLayoutPassForJump()
    }

    /// One run-loop turn that changed the mounted rows at a steady aim without
    /// mounting the target counts against the jump. A turn that moved the clip
    /// changed what the slice should hold, so it proves nothing.
    private func noteLayoutPassForJump() {
        guard var pending = pendingJump else { return }
        if pending.aimedThisPass {
            pending.aimedThisPass = false
            pending.sliceChanged = false
            pendingJump = pending
            return
        }
        guard pending.sliceChanged else { return }
        pending.sliceChanged = false
        pending.passesWithoutRow += 1
        guard pending.passesWithoutRow >= ChatScrollAnchoring.jumpPassesWithoutRow else {
            pendingJump = pending
            return
        }
        pendingJump = nil
        anchor = nil
        dirty = true
        runAfterRelease(pending.finish)
    }

    /// Hands the next clip move to the plane as a reading position: the anchor
    /// is dropped and the move is adopted whatever the document height does.
    private func runAfterRelease(_ finish: (@MainActor () -> Void)?) {
        guard let finish else { return }
        Task { @MainActor [weak self] in
            self?.anchor = nil
            self?.adoptNextClipMove = true
            finish()
        }
    }

    // MARK: Anchor

    private func clipBoundsChanged() {
        guard let geometry = currentGeometry() else { return }
        if followTail, !isApplyingCorrection {
            scheduleSettle()
        }
        let movedExternally = ChatScrollAnchoring.shouldRepick(
            documentHeight: geometry.documentHeight,
            lastSeenDocumentHeight: lastSeenDocumentHeight,
            isApplyingCorrection: isApplyingCorrection
        )
        if pendingJump != nil {
            guard movedExternally else { return }
            // The momentum of a flick that began before the jump is not a new
            // intent (a new one arrives as `cancelJump`): the jump keeps the clip.
            if observation?.isLiveScrollOpen == true {
                dirty = true
                return
            }
            pendingJump = nil
        }
        guard movedExternally || (adoptNextClipMove && !isApplyingCorrection) else { return }
        adoptNextClipMove = false
        anchor = pickAnchor(in: geometry)
        lastSeenDocumentHeight = geometry.documentHeight
    }

    /// Corrections run on layout changes; a scroll animation that lands short
    /// with no further layout change needs this deferred check. Each bounds
    /// change restarts the wait, so it never fights the animation's frames.
    private func scheduleSettle() {
        settleTask?.cancel()
        settleTask = Task { [weak self] in
            do {
                try await Task.sleep(for: Self.settleQuietWindow)
            } catch {
                return
            }
            self?.settle()
        }
    }

    private func settle() {
        settleTask = nil
        guard followTail, !isApplyingCorrection else { return }
        check()
    }

    /// Scrolls the clip back onto the anchor. True when it moved the clip.
    @discardableResult
    private func check() -> Bool {
        guard !isApplyingCorrection, let geometry = currentGeometry() else { return false }
        if let pending = pendingJump {
            return checkJump(pending, in: geometry)
        }
        if anchor == nil {
            anchor = pickAnchor(in: geometry)
        }
        guard let current = anchor else {
            lastSeenDocumentHeight = geometry.documentHeight
            return false
        }
        var rowTop: CGFloat?
        if case .row(let id, _) = current {
            rowTop = documentTop(ofRow: id, in: geometry)
            if rowTop == nil {
                anchor = pickAnchor(in: geometry)
                lastSeenDocumentHeight = geometry.documentHeight
                return false
            }
        }
        lastSeenDocumentHeight = geometry.documentHeight
        guard let target = ChatScrollAnchoring.stationaryClipTop(
            for: current,
            rowTop: rowTop,
            visibleHeight: geometry.visibleHeight,
            documentHeight: geometry.documentHeight
        ), ChatScrollAnchoring.needsCorrection(currentClipTop: geometry.clipTop, targetClipTop: target) else {
            return false
        }
        scroll(to: target, in: geometry)
        return true
    }

    /// A mounted target lands: it becomes the anchor at its placement and the
    /// clip is corrected onto it. Otherwise the clip is aimed at the estimate.
    private func checkJump(_ pending: PendingJump, in geometry: Geometry) -> Bool {
        lastSeenDocumentHeight = geometry.documentHeight
        let rowId = pending.jump.rowId
        if let rect = documentRect(of: probes[rowId]?.view, in: geometry), rect.height > 0 {
            let top = ChatScrollAnchoring.documentTop(
                of: rect,
                documentHeight: geometry.documentHeight,
                isFlipped: geometry.isFlipped
            )
            let landed = ChatScrollAnchoring.Anchor.row(
                id: rowId,
                offsetFromClipTop: ChatScrollAnchoring.jumpOffsetFromClipTop(
                    rowHeight: rect.height,
                    visibleHeight: geometry.visibleHeight
                )
            )
            pendingJump = nil
            anchor = landed
            runAfterRelease(pending.finish)
            guard let target = ChatScrollAnchoring.stationaryClipTop(
                for: landed,
                rowTop: top,
                visibleHeight: geometry.visibleHeight,
                documentHeight: geometry.documentHeight
            ), ChatScrollAnchoring.needsCorrection(currentClipTop: geometry.clipTop, targetClipTop: target) else {
                return false
            }
            scroll(to: target, in: geometry)
            return true
        }
        guard geometry.visibleHeight > 0 else { return false }
        let target = ChatScrollAnchoring.estimatedJumpClipTop(
            pending.jump.estimate(),
            visibleHeight: geometry.visibleHeight,
            documentHeight: geometry.documentHeight
        )
        guard ChatScrollAnchoring.needsCorrection(currentClipTop: geometry.clipTop, targetClipTop: target) else {
            return false
        }
        pendingJump?.aimedThisPass = true
        scroll(to: target, in: geometry)
        return true
    }

    private func scroll(to documentTop: CGFloat, in geometry: Geometry) {
        isApplyingCorrection = true
        defer { isApplyingCorrection = false }
        let originY = ChatScrollAnchoring.clipOriginY(
            documentTop: documentTop,
            visibleHeight: geometry.visibleHeight,
            documentHeight: geometry.documentHeight,
            isFlipped: geometry.isFlipped
        )
        geometry.clipView.scroll(to: NSPoint(x: geometry.clipView.bounds.origin.x, y: originY))
        scrollView?.reflectScrolledClipView(geometry.clipView)
    }

    // MARK: Geometry

    private func currentGeometry() -> Geometry? {
        guard let scrollView, let documentView = scrollView.documentView else { return nil }
        let metrics = ChatScrollClip.metrics(in: scrollView)
        return Geometry(
            clipView: scrollView.contentView,
            documentView: documentView,
            documentHeight: documentView.frame.height,
            visibleHeight: metrics.visibleHeight,
            clipTop: metrics.documentTopOffset,
            isFlipped: scrollView.contentView.isFlipped
        )
    }

    private func pickAnchor(in geometry: Geometry) -> ChatScrollAnchoring.Anchor? {
        ChatScrollAnchoring.pickAnchor(
            rows: rowRects(in: geometry),
            clipTop: geometry.clipTop,
            visibleHeight: geometry.visibleHeight,
            documentHeight: geometry.documentHeight,
            tailThreshold: tailThreshold,
            followTail: followTail
        )
    }

    private func rowRects(in geometry: Geometry) -> [ChatScrollAnchoring.RowRect] {
        probes.compactMap { id, entry in
            guard let rect = documentRect(of: entry.view, in: geometry), rect.height > 0 else { return nil }
            let top = ChatScrollAnchoring.documentTop(
                of: rect,
                documentHeight: geometry.documentHeight,
                isFlipped: geometry.isFlipped
            )
            return ChatScrollAnchoring.RowRect(id: id, top: top, bottom: top + rect.height)
        }
    }

    private func documentTop(ofRow id: String, in geometry: Geometry) -> CGFloat? {
        guard let rect = documentRect(of: probes[id]?.view, in: geometry) else { return nil }
        return ChatScrollAnchoring.documentTop(
            of: rect,
            documentHeight: geometry.documentHeight,
            isFlipped: geometry.isFlipped
        )
    }

    private func documentRect(of view: NSView?, in geometry: Geometry) -> CGRect? {
        guard let view, view.isDescendant(of: geometry.documentView) else { return nil }
        return view.convert(view.bounds, to: geometry.documentView)
    }
}
