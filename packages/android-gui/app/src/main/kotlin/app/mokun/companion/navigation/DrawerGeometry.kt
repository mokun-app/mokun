package app.mokun.companion.navigation

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The drawer's geometry and the rule for who owns a drag. Pure: the shell feeds it pixels and reads numbers.
 * The drawer lies behind the chat: opening slides the chat aside as a rounded card at full height.
 */
object DrawerGeometry {
    const val WIDTH_FRACTION = 0.84f

    /** A drag that starts in this share of the width, from the left, may open the drawer. */
    const val OPEN_ZONE_FRACTION = 0.35f

    /** The chat card's corner in dp at full open, near the phone's own screen corner. @provenance design */
    const val CARD_RADIUS_DP = 44f

    /** How far behind the card the drawer starts, as a share of its width, so it drifts in under the card. @provenance design */
    const val PARALLAX = 0.25f

    /** A drag counts as horizontal when it travels this much further across than down. */
    const val HORIZONTAL_BIAS = 1.5f

    /** Travel in dp before a drag is decided. */
    const val MINIMUM_TRAVEL_DP = 12f

    fun width(container: Float): Float = container * WIDTH_FRACTION

    fun isHorizontal(dx: Float, dy: Float, minimumTravel: Float): Boolean = abs(dx) > minimumTravel && abs(dx) > abs(dy) * HORIZONTAL_BIAS

    fun opens(startX: Float, dx: Float, dy: Float, container: Float, minimumTravel: Float): Boolean =
        startX <= container * OPEN_ZONE_FRACTION && dx > 0 && isHorizontal(dx, dy, minimumTravel)

    /** Rows in the drawer carry no swipes, so a leftward drag anywhere closes it. */
    fun closes(dx: Float, dy: Float, minimumTravel: Float): Boolean = dx < 0 && isHorizontal(dx, dy, minimumTravel)

    enum class Owner { Undecided, Drawer, Content }

    /**
     * Who owns a drag: the drawer or the content under the finger. Decided once, as soon as the drag has
     * moved [minimumTravel] along either axis, so a scroll never turns into a drawer drag midway.
     */
    fun owner(open: Boolean, startX: Float, dx: Float, dy: Float, container: Float, minimumTravel: Float): Owner {
        if (max(abs(dx), abs(dy)) <= minimumTravel) return Owner.Undecided
        val drawer = if (open) closes(dx, dy, minimumTravel) else opens(startX, dx, dy, container, minimumTravel)
        return if (drawer) Owner.Drawer else Owner.Content
    }

    /** The drawer's offset at [progress]: a quarter of its width behind, settling at 0 when open. */
    fun drawerOffset(progress: Float, width: Float): Float = -width * PARALLAX * (1 - progress)

    /** 0 closed ... 1 open while the finger moves. */
    fun progress(open: Boolean, drag: Float, width: Float): Float {
        if (width <= 0f) return 0f
        return min(max(((if (open) width else 0f) + drag) / width, 0f), 1f)
    }

    /** Where the drawer settles when the finger lifts: by its projected end, past the middle. */
    fun settlesOpen(open: Boolean, predictedTravel: Float, width: Float): Boolean = (if (open) width else 0f) + predictedTravel > width / 2
}
