import UIKit

/// Asks UIKit what lies under a window point: the drawer drag is a SwiftUI gesture beside the chat's own
/// scroll views, and only the views themselves know whether they can still scroll.
@MainActor
enum DrawerScrollProbe {
    /// Whether a sideways scroll view under `point` (window coordinates) keeps a rightward drag.
    static func contentKeepsRightwardDrag(at point: CGPoint, in window: UIWindow? = keyWindow) -> Bool {
        guard let window else { return false }
        var view: UIView? = frontScrollView(at: point, in: window, window: window)
        while let current = view {
            if let scroll = current as? UIScrollView, scroll.isScrollEnabled, keeps(scroll) { return true }
            view = current.superview
        }
        return false
    }

    /// The front-most, deepest visible scroll view under `point`. A walk, not `hitTest`: a SwiftUI hosting
    /// view answers `hitTest` itself and never names the `UIScrollView` behind a `ScrollView`.
    private static func frontScrollView(at point: CGPoint, in view: UIView, window: UIWindow) -> UIScrollView? {
        guard !view.isHidden, view.alpha > 0.01 else { return nil }
        let inside = view.bounds.contains(view.convert(point, from: window))
        if view.clipsToBounds && !inside { return nil }
        for subview in view.subviews.reversed() {
            if let found = frontScrollView(at: point, in: subview, window: window) { return found }
        }
        return inside ? view as? UIScrollView : nil
    }

    private static func keeps(_ scroll: UIScrollView) -> Bool {
        let inset = scroll.adjustedContentInset
        return DrawerGesture.contentKeepsRightwardDrag(
            offsetX: scroll.contentOffset.x, leadingInset: inset.left,
            contentWidth: scroll.contentSize.width, viewportWidth: scroll.bounds.width - inset.left - inset.right)
    }

    private static var keyWindow: UIWindow? {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    }
}
