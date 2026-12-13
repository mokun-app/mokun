import CoreGraphics

/// Where the agent's target sits over the drawn page: viewport CSS px → the surface's points, the
/// inverse of how a touch maps into the viewport. Pure, so tests need no screen.
enum BrowserAgentGeometry {
    /// An area of the viewport in the surface's points; nil while no frame is drawn.
    static func surfaceRect(_ region: CGRect, imageRect: CGRect, viewport: CGSize) -> CGRect? {
        guard imageRect.width > 0, imageRect.height > 0, viewport.width > 0, viewport.height > 0 else { return nil }
        let scaleX = imageRect.width / viewport.width
        let scaleY = imageRect.height / viewport.height
        return CGRect(
            x: imageRect.minX + region.minX * scaleX, y: imageRect.minY + region.minY * scaleY,
            width: region.width * scaleX, height: region.height * scaleY)
    }

    /// The pointer's tip for a target: its centre, kept inside the drawn page.
    static func tip(of region: CGRect, imageRect: CGRect, viewport: CGSize) -> CGPoint? {
        guard let rect = surfaceRect(region, imageRect: imageRect, viewport: viewport) else { return nil }
        return CGPoint(
            x: min(max(rect.midX, imageRect.minX), imageRect.maxX),
            y: min(max(rect.midY, imageRect.minY), imageRect.maxY))
    }

    /// An intent older than this has been played already; a pane opened late shows nothing.
    /// @provenance design — the cursor's idle fade.
    static let idleFade: Duration = .milliseconds(1_500)

    /// Glide time by distance, ease-out. @provenance design
    static func glide(distance: CGFloat) -> Double {
        0.18 + 0.14 * min(distance / 400, 1)
    }

    static func isFresh(_ intent: BrowserPaneState.AgentIntent, activeTabId: String?) -> Bool {
        guard intent.ageMs < 1_500 else { return false }
        guard let tab = intent.tabId, let active = activeTabId else { return true }
        return tab == active
    }
}
