import AppKit

/// A step through the transcript taken with the keyboard while the message field has the focus.
enum TranscriptScrollStep {
    case pageUp, pageDown, start, end

    static let requested = Notification.Name("mokunScrollTranscript")

    /// Page keys always mean the transcript: a message is never pages long. Home, End and ⌘↑ / ⌘↓ do while there
    /// is no text to move through.
    init?(_ event: NSEvent, fieldIsEmpty: Bool) {
        guard event.modifierFlags.isDisjoint(with: [.shift, .control, .option]) else { return nil }
        let command = event.modifierFlags.contains(.command)
        switch event.specialKey {
        case .pageUp? where !command: self = .pageUp
        case .pageDown? where !command: self = .pageDown
        case .home? where fieldIsEmpty && !command, .upArrow? where fieldIsEmpty && command: self = .start
        case .end? where fieldIsEmpty && !command, .downArrow? where fieldIsEmpty && command: self = .end
        default: return nil
        }
    }

    /// Asks the transcript in `window` to take the step.
    @MainActor
    func request(in window: NSWindow?) {
        guard let window else { return }
        NotificationCenter.default.post(name: Self.requested, object: window, userInfo: ["step": self])
    }

    /// Moves the clip itself: AppKit's own page commands glide in a nested event loop.
    @MainActor
    func scroll(_ scrollView: NSScrollView) {
        let clip = scrollView.contentView
        let metrics = ChatScrollClip.metrics(in: scrollView)
        let page = max(metrics.visibleHeight - scrollView.verticalPageScroll, metrics.visibleHeight / 2)
        let wanted = switch self {
        case .pageUp: -page
        case .pageDown: page
        case .start: -metrics.documentTopOffset
        case .end: metrics.distanceFromBottom
        }
        let distance = min(max(wanted, -metrics.documentTopOffset), metrics.distanceFromBottom)
        clip.scroll(to: NSPoint(x: clip.bounds.minX, y: clip.bounds.minY + (clip.isFlipped ? distance : -distance)))
        scrollView.reflectScrolledClipView(clip)
    }
}
