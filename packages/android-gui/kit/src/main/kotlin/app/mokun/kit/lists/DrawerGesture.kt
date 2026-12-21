package app.mokun.kit.lists

import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The drawer's geometry and gesture rules. Pure: the shell feeds it points and reads booleans.
 * The drawer lies behind the chat; opening slides the chat aside as a rounded card at full height.
 */
public object DrawerGesture {
    public const val WIDTH_FRACTION: Double = 0.84

    /** A drag that starts in this share of the screen, from the left, may open the drawer. */
    public const val OPEN_ZONE_FRACTION: Double = 0.35
    public const val CARD_RADIUS: Double = 44.0
    public const val DRAWER_PARALLAX: Double = 0.25

    /** A drag counts as horizontal when it travels this much further across than down. */
    public const val HORIZONTAL_BIAS: Double = 1.5
    public const val MINIMUM_TRAVEL: Double = 12.0

    /** Sub-point offsets a settled scroll view rests at; not room to scroll. */
    public const val EDGE_SLACK: Double = 1.0

    public enum class Owner { UNDECIDED, DRAWER, CONTENT }

    public fun width(container: Double): Double = container * WIDTH_FRACTION

    public fun isHorizontal(dx: Double, dy: Double): Boolean =
        abs(dx) > MINIMUM_TRAVEL && abs(dx) > abs(dy) * HORIZONTAL_BIAS

    public fun opens(startX: Double, dx: Double, dy: Double, container: Double): Boolean =
        startX <= container * OPEN_ZONE_FRACTION && dx > 0 && isHorizontal(dx, dy)

    /** Rows in the drawer carry no swipes, so a leftward drag anywhere closes it. */
    public fun closes(dx: Double, dy: Double): Boolean = dx < 0 && isHorizontal(dx, dy)

    /**
     * Content that scrolls sideways under the finger and can still scroll toward its start (a table, a
     * code block, a chip row) keeps a rightward drag for itself.
     */
    public fun contentKeepsRightwardDrag(offsetX: Double, leadingInset: Double, contentWidth: Double, viewportWidth: Double): Boolean =
        contentWidth > viewportWidth + EDGE_SLACK && offsetX > -leadingInset + EDGE_SLACK

    /** Decided once, as soon as the drag has moved the minimum travel along either axis. */
    public fun owner(open: Boolean, startX: Double, dx: Double, dy: Double, container: Double): Owner {
        if (max(abs(dx), abs(dy)) <= MINIMUM_TRAVEL) return Owner.UNDECIDED
        val drawer = if (open) closes(dx, dy) else opens(startX, dx, dy, container)
        return if (drawer) Owner.DRAWER else Owner.CONTENT
    }

    /** A quarter of the drawer's width behind, settling at 0 when open. */
    public fun drawerOffset(progress: Double, width: Double): Double = -width * DRAWER_PARALLAX * (1 - progress)

    /** 0 closed to 1 open while the finger moves. */
    public fun progress(open: Boolean, drag: Double, width: Double): Double {
        if (width <= 0) return 0.0
        return min(max(((if (open) width else 0.0) + drag) / width, 0.0), 1.0)
    }

    /** Where the drawer settles when the finger lifts: by its projected end, past the middle. */
    public fun settlesOpen(open: Boolean, predictedTravel: Double, width: Double): Boolean =
        (if (open) width else 0.0) + predictedTravel > width / 2
}
