import CoreGraphics
import Foundation

/// Touch → remote page: how a finger on the streamed frame maps to the
/// viewport the runtime renders at, and how the frame loop paces itself.
/// Pure, so a touch client tests it without a screen.
public enum BrowserViewportMapping {
    /// Aspect-fit rect of an `imageSize` frame inside `container`, top aligned
    /// and horizontally centered.
    public static func imageRect(container: CGSize, imageSize: CGSize) -> CGRect {
        guard container.width > 0, container.height > 0, imageSize.width > 0, imageSize.height > 0 else {
            return .zero
        }
        let scale = min(container.width / imageSize.width, container.height / imageSize.height)
        let size = CGSize(width: imageSize.width * scale, height: imageSize.height * scale)
        return CGRect(x: (container.width - size.width) / 2, y: 0, width: size.width, height: size.height)
    }

    /// A point in the container → viewport CSS px; nil outside the drawn frame.
    public static func viewportPoint(local: CGPoint, imageRect: CGRect, viewport: CGSize) -> CGPoint? {
        guard imageRect.width > 0, imageRect.height > 0, imageRect.contains(local) else { return nil }
        let x = (local.x - imageRect.minX) * (viewport.width / imageRect.width)
        let y = (local.y - imageRect.minY) * (viewport.height / imageRect.height)
        return CGPoint(x: min(x.rounded(), viewport.width - 1), y: min(y.rounded(), viewport.height - 1))
    }

    /// A finger moving by `travel` points → wheel delta in CSS px with the
    /// web sign: the content follows the finger, so dragging up scrolls down.
    public static func wheelDelta(travel: CGSize, imageRect: CGRect, viewport: CGSize) -> CGSize {
        guard imageRect.width > 0, imageRect.height > 0 else { return .zero }
        return CGSize(
            width: -travel.width * (viewport.width / imageRect.width),
            height: -travel.height * (viewport.height / imageRect.height)
        )
    }

    /// Travel within which a finger is still a tap.
    /// @provenance design — a fingertip jitters by a few points.
    public static let tapSlop: CGFloat = 10
    /// A touch held this long is a long press.
    /// @provenance design — the platform's long-press delay.
    public static let longPressDelay: TimeInterval = 0.5
    /// Smaller than this is a sheet mid-animation, not a page.
    /// @provenance design
    public static let minViewportSide: CGFloat = 40
    /// Device scale above this only costs frame bytes.
    /// @provenance cap
    public static let maxDeviceScale: CGFloat = 2

    public enum Touch: Equatable, Sendable {
        case tap, longPress, pan
    }

    /// What a finished touch was. Within `slop` points of travel it is a tap
    /// (a long press once held for `longPressAfter` seconds); farther, a pan.
    public static func classify(
        travel: CGFloat, duration: TimeInterval, slop: CGFloat = tapSlop, longPressAfter: TimeInterval = longPressDelay
    ) -> Touch {
        if travel > slop { return .pan }
        return duration >= longPressAfter ? .longPress : .tap
    }

    /// The page area in points is the viewport in CSS px; too small to be a
    /// page is not sent (a sheet mid-animation).
    public static func resizeTarget(for size: CGSize) -> (width: Int, height: Int)? {
        guard size.width >= minViewportSide, size.height >= minViewportSide else { return nil }
        return (Int(size.width.rounded()), Int(size.height.rounded()))
    }

    /// Device scale sent with the resize: the screen's, capped at 2.
    public static func deviceScaleFactor(screenScale: CGFloat) -> Double {
        Double(min(max(screenScale, 1), maxDeviceScale))
    }
}

/// Pacing of the frame long poll: the poll itself waits for a new frame, so a
/// pause is only for failures and for the background.
public enum BrowserFramePacing {
    public static let backgroundPause: Duration = .milliseconds(500)
    public static let failurePause: Duration = .milliseconds(250)
    public static let maxFailurePause: Duration = .seconds(4)
    /// Failures in a row beyond which the doubling stops (the cap above is reached first).
    /// @provenance cap
    private static let maxDoublings = 8

    /// Doubling per failure in a row up to `maxFailurePause` (no hot loop
    /// against a broken runtime); a short pause while not active keeps the
    /// runtime's watch grace alive without a busy loop.
    public static func pause(afterRead answered: Bool, appActive: Bool, failures: Int = 1) -> Duration? {
        if !answered {
            let doubled = failurePause * (1 << min(max(failures - 1, 0), maxDoublings))
            return min(doubled, maxFailurePause)
        }
        return appActive ? nil : backgroundPause
    }
}
