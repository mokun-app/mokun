package app.mokun.kit.browser

import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/** How a finger on the streamed frame maps to the viewport the computer renders at (`contracts/browser-view.json`). */
public object ViewportMapping {
    /** Travel within which a finger is still a tap. @provenance design */
    public const val TAP_SLOP: Double = 10.0

    /** A touch held this long is a long press. @provenance design */
    public const val LONG_PRESS_SECONDS: Double = 0.5

    /** Smaller than this is a sheet mid-animation, not a page. @provenance design */
    public const val MIN_VIEWPORT_SIDE: Double = 40.0

    /** Device scale above this only costs frame bytes. @provenance cap */
    public const val MAX_DEVICE_SCALE: Double = 2.0

    public enum class Touch { Tap, LongPress, Pan }

    /** Aspect-fit rect of the frame inside the container, top aligned and horizontally centred. */
    public fun imageRect(container: Sz, image: Sz): Rc {
        if (container.width <= 0 || container.height <= 0 || image.width <= 0 || image.height <= 0) return Rc.Zero
        val scale = min(container.width / image.width, container.height / image.height)
        val w = image.width * scale
        return Rc((container.width - w) / 2, 0.0, w, image.height * scale)
    }

    /** A point in the container to viewport CSS px; null outside the drawn frame. */
    public fun viewportPoint(local: Pt, imageRect: Rc, viewport: Sz): Pt? {
        if (imageRect.width <= 0 || imageRect.height <= 0 || !imageRect.contains(local)) return null
        val x = (local.x - imageRect.x) * (viewport.width / imageRect.width)
        val y = (local.y - imageRect.y) * (viewport.height / imageRect.height)
        return Pt(min(roundHalfUp(x), viewport.width - 1), min(roundHalfUp(y), viewport.height - 1))
    }

    /** A finger moving by [travel] points as a wheel delta in CSS px, web sign: dragging up scrolls down. */
    public fun wheelDelta(travel: Sz, imageRect: Rc, viewport: Sz): Sz {
        if (imageRect.width <= 0 || imageRect.height <= 0) return Sz.Zero
        return Sz(-travel.width * (viewport.width / imageRect.width), -travel.height * (viewport.height / imageRect.height))
    }

    /** What a finished touch was: within [slop] of travel a tap (a long press once held for [longPressAfter] seconds), farther a pan. */
    public fun classify(travel: Double, durationSeconds: Double, slop: Double = TAP_SLOP, longPressAfter: Double = LONG_PRESS_SECONDS): Touch = when {
        travel > slop -> Touch.Pan
        durationSeconds >= longPressAfter -> Touch.LongPress
        else -> Touch.Tap
    }

    /** The straight-line travel of a touch. */
    public fun travel(dx: Double, dy: Double): Double = hypot(dx, dy)

    /** The page area as whole px; null while it is too small to be a page. */
    public fun resizeTarget(size: Sz): Pair<Int, Int>? {
        if (size.width < MIN_VIEWPORT_SIDE || size.height < MIN_VIEWPORT_SIDE) return null
        return roundHalfUp(size.width).toInt() to roundHalfUp(size.height).toInt()
    }

    /** The scale sent with the resize: the screen's, between 1 and [MAX_DEVICE_SCALE]. */
    public fun deviceScaleFactor(screenScale: Double): Double = min(max(screenScale, 1.0), MAX_DEVICE_SCALE)

    // The inputs are never negative here, where half-up and half-away-from-zero agree.
    private fun roundHalfUp(v: Double): Double = floor(v + 0.5)
}

/** The pause between two reads of the frame long poll: the poll itself waits for a new frame, so a pause only follows failures and the background. */
public object FramePacing {
    /** @provenance design */
    public const val BACKGROUND_PAUSE_MS: Long = 500

    /** @provenance design */
    public const val FAILURE_PAUSE_MS: Long = 250

    /** @provenance cap */
    public const val MAX_FAILURE_PAUSE_MS: Long = 4_000

    /** Failures in a row beyond which the doubling stops; the cap above is reached first. @provenance cap */
    private const val MAX_DOUBLINGS: Int = 8

    /** Milliseconds to wait after a read, or null to ask again at once. */
    public fun pauseMs(answered: Boolean, appActive: Boolean, failures: Int = 1): Long? {
        if (!answered) {
            val doubled = FAILURE_PAUSE_MS shl min(max(failures - 1, 0), MAX_DOUBLINGS)
            return min(doubled, MAX_FAILURE_PAUSE_MS)
        }
        return if (appActive) null else BACKGROUND_PAUSE_MS
    }
}
