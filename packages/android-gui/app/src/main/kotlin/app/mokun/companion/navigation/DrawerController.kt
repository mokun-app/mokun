package app.mokun.companion.navigation

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.mokun.design.tokens.MotionTokens
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

/**
 * The drawer's position: open or closed as the person's intent, and a [progress] from 0 to 1 that follows a
 * finger while one is down and settles with a spring that does not overshoot. With animations removed in
 * the system settings the drawer jumps instead of gliding; a finger still moves it.
 */
class DrawerController(
    private val scope: CoroutineScope,
    initiallyOpen: Boolean,
    private val reducedMotion: () -> Boolean,
    private val onOpenChange: (Boolean) -> Unit = {},
) {
    var isOpen: Boolean by mutableStateOf(initiallyOpen)
        private set

    var progress: Float by mutableFloatStateOf(if (initiallyOpen) 1f else 0f)
        private set

    /** A finger is moving the drawer: the content behind holds still. */
    var dragging: Boolean by mutableStateOf(false)
        private set

    /** The drawer's width in pixels, set by the layout that knows the container. */
    var widthPx: Float = 0f

    private var settling: Job? = null
    private var dragStart = 0f

    fun open() = settle(true)

    fun close() = settle(false)

    fun beginDrag() {
        settling?.cancel()
        dragging = true
        dragStart = progress
    }

    fun dragBy(dx: Float) {
        if (widthPx <= 0f) return
        progress = (progress + dx / widthPx).coerceIn(0f, 1f)
    }

    /** Sets the progress directly (a predictive back gesture scrubbing the drawer shut). */
    fun scrubTo(value: Float) {
        settling?.cancel()
        progress = value.coerceIn(0f, 1f)
    }

    /** The finger lifted at [velocityPx] px/s: it settles by its projected end. */
    fun endDrag(velocityPx: Float) {
        dragging = false
        val travel = (progress - dragStart) * widthPx + velocityPx * PROJECTION_SECONDS
        settle(DrawerGeometry.settlesOpen(dragStart >= HALF, travel, widthPx))
    }

    fun cancelDrag() {
        dragging = false
        settle(isOpen)
    }

    private fun settle(open: Boolean) {
        isOpen = open
        onOpenChange(open)
        settling?.cancel()
        val target = if (open) 1f else 0f
        if (reducedMotion()) {
            progress = target
            return
        }
        settling = scope.launch {
            animate(progress, target, animationSpec = spring(Spring.DampingRatioNoBouncy, MotionTokens.sendSpring.stiffness)) { value, _ ->
                progress = value
            }
        }
    }

    private companion object {
        const val HALF = 0.5f

        /** How far ahead a lifted finger's speed carries the drawer, like the system's projected end. @provenance design */
        const val PROJECTION_SECONDS = 0.25f
    }
}
