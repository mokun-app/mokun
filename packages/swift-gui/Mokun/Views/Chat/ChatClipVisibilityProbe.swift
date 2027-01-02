import AppKit
import SwiftUI

/// AppKit clip geometry for the transcript ScrollView — one owner for
/// document-top offset, distance-from-bottom, and visible height. Raw
/// `origin.y` and SwiftUI PreferenceKeys invert top vs tail; `isFlipped`
/// normalization does not. Every observer lives inside the document view,
/// so AppKit's own `enclosingScrollView` (a superview walk) finds the clip;
/// a `.background` on the ScrollView itself is a sibling and never would.
enum ChatScrollClip {
    /// A legacy wheel notch: no gesture phase, no momentum. A trackpad or Magic
    /// Mouse scroll always carries one of the two, so momentum can never pass.
    static func isDiscreteWheelStep(_ event: NSEvent?) -> Bool {
        guard let event, event.type == .scrollWheel else { return false }
        return event.phase.isEmpty && event.momentumPhase.isEmpty
    }

    @MainActor
    static func metrics(in scrollView: NSScrollView) -> ChatClipMetrics {
        let clipView = scrollView.contentView
        let documentHeight = scrollView.documentView?.frame.height ?? 0
        let visibleRect = clipView.bounds
        let isFlipped = clipView.isFlipped
        return ChatClipMetrics(
            documentTopOffset: ChatRenderState.documentTopScrollOffset(
                visibleRect: visibleRect,
                documentHeight: documentHeight,
                isFlipped: isFlipped
            ),
            distanceFromBottom: ChatRenderState.distanceFromDocumentBottom(
                visibleRect: visibleRect,
                documentHeight: documentHeight,
                isFlipped: isFlipped
            ),
            visibleHeight: max(0, visibleRect.height)
        )
    }
}

/// Raw clip geometry in document-top terms. Decisions read it as it is;
/// observed UI state only receives quantized copies (`ChatRenderState.viewportBucket`).
struct ChatClipMetrics: Equatable {
    var documentTopOffset: CGFloat = 0
    var distanceFromBottom: CGFloat = 0
    var visibleHeight: CGFloat = 0
}

/// The clip metrics at the grain the transcript body observes
/// (`ChatRenderState.viewportBucket`); the visible height is exact.
struct ChatObservedViewport: Equatable {
    var documentTopOffset: CGFloat = 0
    var distanceFromBottom: CGFloat = 0
    var visibleHeight: CGFloat = 0

    init() {}

    /// A clip that has not been laid out yet reports no height; the last one stands.
    init(metrics: ChatClipMetrics, keepingHeightOf previous: ChatObservedViewport) {
        documentTopOffset = ChatRenderState.viewportBucket(metrics.documentTopOffset)
        distanceFromBottom = ChatRenderState.viewportBucket(metrics.distanceFromBottom)
        visibleHeight = metrics.visibleHeight >= 8 ? metrics.visibleHeight : previous.visibleHeight
    }
}

/// Clip-bounds, document-frame and live-scroll observation of one scroll view,
/// torn down with the object. `queue: nil` delivers synchronously on the posting
/// (main) thread, in registration order — after the clip's own clamp.
///
/// `onLiveScrollStart` is the user's hand on the transcript: AppKit posts the
/// live-scroll notifications for wheel, trackpad and scroller tracking and never
/// for `scroll(to:)` or SwiftUI `scrollTo`, so layout growth cannot trigger it.
/// It fires once per session, at `willStartLiveScroll`; momentum belongs to
/// that session and does not fire again. It is delivered synchronously whatever
/// `queue` says, so a pause lands before the clip moves.
@MainActor
final class ChatClipObservation {
    /// Whether a `willStart…didEnd` bracket is open.
    @MainActor
    private final class LiveScrollBracket {
        var isOpen = false
    }

    // Notification tokens are removed in the nonisolated deinit.
    nonisolated(unsafe) private var tokens: [NSObjectProtocol] = []
    private let liveScroll = LiveScrollBracket()
    /// A user scroll session (drag, flick and its momentum) is running.
    var isLiveScrollOpen: Bool { liveScroll.isOpen }

    init(
        scrollView: NSScrollView,
        queue: OperationQueue?,
        onBoundsChange: @escaping @MainActor () -> Void,
        /// The document or the clip resized: the tail moved without the clip bounds changing.
        onFrameChange: (@MainActor () -> Void)? = nil,
        onLiveScrollStart: (@MainActor () -> Void)? = nil
    ) {
        let center = NotificationCenter.default
        let clipView = scrollView.contentView
        clipView.postsBoundsChangedNotifications = true
        tokens.append(center.addObserver(
            forName: NSView.boundsDidChangeNotification,
            object: clipView,
            queue: queue
        ) { _ in
            MainActor.assumeIsolated { onBoundsChange() }
        })
        if let onFrameChange {
            for view in [scrollView.documentView, clipView].compactMap({ $0 }) {
                view.postsFrameChangedNotifications = true
                tokens.append(center.addObserver(
                    forName: NSView.frameDidChangeNotification,
                    object: view,
                    queue: queue
                ) { _ in
                    MainActor.assumeIsolated { onFrameChange() }
                })
            }
        }
        if let onLiveScrollStart {
            let bracket = liveScroll
            tokens.append(center.addObserver(
                forName: NSScrollView.willStartLiveScrollNotification,
                object: scrollView,
                queue: nil
            ) { _ in
                MainActor.assumeIsolated {
                    bracket.isOpen = true
                    onLiveScrollStart()
                }
            })
            tokens.append(center.addObserver(
                forName: NSScrollView.didEndLiveScrollNotification,
                object: scrollView,
                queue: nil
            ) { _ in
                MainActor.assumeIsolated { bracket.isOpen = false }
            })
            // A legacy wheel notch posts `didLiveScroll` with no bracket around it.
            tokens.append(center.addObserver(
                forName: NSScrollView.didLiveScrollNotification,
                object: scrollView,
                queue: nil
            ) { _ in
                MainActor.assumeIsolated {
                    if !bracket.isOpen, ChatScrollClip.isDiscreteWheelStep(NSApp.currentEvent) {
                        onLiveScrollStart()
                    }
                }
            })
        }
    }

    deinit {
        for token in tokens {
            NotificationCenter.default.removeObserver(token)
        }
    }
}

/// Reports whether this view intersects the enclosing clip — a geometric fact,
/// not a reconstructed document-top offset. Clip `origin.y` and SwiftUI
/// PreferenceKeys invert top vs tail; intersection does not.
struct ChatClipVisibilityProbe: NSViewRepresentable {
    var onVisible: (Bool) -> Void

    func makeNSView(context: Context) -> ProbeView {
        let view = ProbeView()
        view.onVisible = onVisible
        return view
    }

    func updateNSView(_ view: ProbeView, context: Context) {
        view.onVisible = onVisible
    }

    final class ProbeView: NSView {
        var onVisible: (Bool) -> Void = { _ in }
        private var clipObservation: ChatClipObservation?
        private var lastVisible: Bool?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            clipObservation = nil
            if window == nil {
                emit(false)
                return
            }
            DispatchQueue.main.async { [weak self] in
                guard let self, let scrollView = self.enclosingScrollView else { return }
                self.clipObservation = ChatClipObservation(
                    scrollView: scrollView,
                    queue: .main,
                    onBoundsChange: { [weak self] in self?.report() }
                )
                self.report()
            }
        }

        override func layout() {
            super.layout()
            report()
        }

        private func report() {
            guard let scrollView = enclosingScrollView else {
                emit(false)
                return
            }
            let clipBounds = scrollView.contentView.bounds
            let rectInClip = convert(bounds, to: scrollView.contentView)
            let slop: CGFloat = 8
            let visible = clipBounds.insetBy(dx: -slop, dy: -slop).intersects(rectInClip)
            emit(visible)
        }

        private func emit(_ visible: Bool) {
            if lastVisible == visible { return }
            lastVisible = visible
            let callback = onVisible
            DispatchQueue.main.async {
                callback(visible)
            }
        }
    }
}

/// Reports the user's scroll on the transcript (`onUserScroll`) and the clip
/// metrics. Intent comes from AppKit's live-scroll notifications, never from
/// where the clip happens to be.
struct ChatScrollIntentObserver: NSViewRepresentable {
    var onUserScroll: () -> Void
    var onClipMetricsChanged: (ChatClipMetrics) -> Void

    func makeNSView(context: Context) -> ScrollIntentNSView {
        let view = ScrollIntentNSView()
        view.onUserScroll = onUserScroll
        view.onClipMetricsChanged = onClipMetricsChanged
        return view
    }

    func updateNSView(_ nsView: ScrollIntentNSView, context: Context) {
        nsView.onUserScroll = onUserScroll
        nsView.onClipMetricsChanged = onClipMetricsChanged
    }

    final class ScrollIntentNSView: NSView {
        var onUserScroll: () -> Void = {}
        var onClipMetricsChanged: (ChatClipMetrics) -> Void = { _ in }
        private var clipObservation: ChatClipObservation?
        private var clipMetricsReportScheduled = false
        private var stepToken: NSObjectProtocol?

        /// Sits inside the document; must never take a click away from a row.
        override func hitTest(_ point: NSPoint) -> NSView? { nil }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            observeScrollView()
            observeScrollKeys()
        }

        private func observeScrollKeys() {
            stepToken.map(NotificationCenter.default.removeObserver)
            stepToken = window.map { window in
                NotificationCenter.default.addObserver(
                    forName: TranscriptScrollStep.requested, object: window, queue: nil
                ) { [weak self] note in
                    let step = note.userInfo?["step"] as? TranscriptScrollStep
                    MainActor.assumeIsolated {
                        guard let self, let step, let scrollView = self.enclosingScrollView else { return }
                        self.onUserScroll()
                        step.scroll(scrollView)
                    }
                }
            }
        }

        private func reportClipMetrics() {
            guard let scrollView = enclosingScrollView else { return }
            onClipMetricsChanged(ChatScrollClip.metrics(in: scrollView))
        }

        private func scheduleClipMetricsReport() {
            guard !clipMetricsReportScheduled else { return }
            clipMetricsReportScheduled = true
            DispatchQueue.main.async { [weak self] in
                guard let self else { return }
                self.clipMetricsReportScheduled = false
                self.reportClipMetrics()
            }
        }

        private func observeScrollView() {
            clipObservation = nil
            DispatchQueue.main.async { [weak self] in
                guard let self, let scrollView = self.enclosingScrollView else { return }
                self.clipObservation = ChatClipObservation(
                    scrollView: scrollView,
                    queue: .main,
                    onBoundsChange: { [weak self] in self?.scheduleClipMetricsReport() },
                    onFrameChange: { [weak self] in self?.scheduleClipMetricsReport() },
                    onLiveScrollStart: { [weak self] in self?.onUserScroll() }
                )
                self.scheduleClipMetricsReport()
            }
        }
    }
}
