import CoreGraphics

/// When a transcript offers the button back to its newest line. Shared so Mac and Companion agree:
/// it is for a reader who left the tail on purpose and is far enough above it that scrolling back by
/// hand would be a chore, and it goes as soon as they are near the bottom again.
public enum JumpToLatest {
    /// About four or five chat bubbles above the bottom edge.
    public static let distance: CGFloat = 300

    public static func isFar(distanceFromBottom: CGFloat) -> Bool {
        distanceFromBottom >= distance
    }
}
