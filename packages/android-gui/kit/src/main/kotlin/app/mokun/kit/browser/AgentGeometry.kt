package app.mokun.kit.browser

import kotlin.math.max
import kotlin.math.min

/** Where the agent's target sits over the drawn page: viewport CSS px to the surface's points, the inverse of a touch's mapping. */
public object AgentGeometry {
    /** An intent older than this has been played already; a pane opened late shows nothing. @provenance design */
    public const val IDLE_FADE_MS: Long = 1_500

    private const val FRESH_MS: Double = 1_500.0
    private const val GLIDE_BASE_SECONDS: Double = 0.18
    private const val GLIDE_SPAN_SECONDS: Double = 0.14
    private const val GLIDE_FULL_DISTANCE: Double = 400.0

    /** An area of the viewport in the surface's points; null while no frame is drawn. */
    public fun surfaceRect(region: Rc, imageRect: Rc, viewport: Sz): Rc? {
        if (imageRect.width <= 0 || imageRect.height <= 0 || viewport.width <= 0 || viewport.height <= 0) return null
        val scaleX = imageRect.width / viewport.width
        val scaleY = imageRect.height / viewport.height
        return Rc(imageRect.x + region.x * scaleX, imageRect.y + region.y * scaleY, region.width * scaleX, region.height * scaleY)
    }

    /** The pointer's tip for a target: its centre, kept inside the drawn page. */
    public fun tip(region: Rc, imageRect: Rc, viewport: Sz): Pt? {
        val rect = surfaceRect(region, imageRect, viewport) ?: return null
        return Pt(min(max(rect.midX, imageRect.x), imageRect.maxX), min(max(rect.midY, imageRect.y), imageRect.maxY))
    }

    /** Glide time by distance, ease-out, in seconds. */
    public fun glideSeconds(distance: Double): Double = GLIDE_BASE_SECONDS + GLIDE_SPAN_SECONDS * min(distance / GLIDE_FULL_DISTANCE, 1.0)

    /** The intent is recent and for the tab on screen. */
    public fun isFresh(ageMs: Double, intentTab: String?, activeTab: String?): Boolean {
        if (ageMs >= FRESH_MS) return false
        if (intentTab == null || activeTab == null) return true
        return intentTab == activeTab
    }
}
