package app.mokun.companion.navigation

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.nestedscroll.NestedScrollConnection
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.unit.Velocity

/**
 * Hands drags to the drawer by one rule, decided once per gesture (see [DrawerGeometry.owner]).
 *
 * Two paths feed the same controller and never both: a drag no child took is judged here from the
 * pointer; a drag a child scrolls takes the drawer only with what that child could not use (a table or a
 * code block dragged right at its start), which arrives as nested-scroll leftover.
 */
fun Modifier.drawerGestures(controller: DrawerController, containerPx: Float, minimumTravelPx: Float): Modifier {
    val state = GestureState()
    val connection = LeftoverConnection(controller, state, containerPx)
    return this
        .nestedScroll(connection)
        .pointerInput(controller, containerPx, minimumTravelPx) {
            awaitEachGesture { followPointer(controller, state, containerPx, minimumTravelPx) }
        }
}

/** Where the current gesture began; shared by the two paths. */
internal class GestureState {
    var startX = 0f
}

private suspend fun androidx.compose.ui.input.pointer.AwaitPointerEventScope.followPointer(
    controller: DrawerController,
    state: GestureState,
    container: Float,
    travel: Float,
) {
    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
    state.startX = down.position.x
    val velocity = VelocityTracker()
    velocity.addPosition(down.uptimeMillis, down.position)
    var dx = 0f
    var dy = 0f
    var owner = DrawerGeometry.Owner.Undecided
    while (true) {
        val event = awaitPointerEvent(PointerEventPass.Final)
        val change = event.changes.firstOrNull { it.id == down.id } ?: return
        if (!change.pressed) {
            if (owner == DrawerGeometry.Owner.Drawer) controller.endDrag(velocity.calculateVelocity().x)
            return
        }
        // A child that took the drag keeps it, whatever it does with it.
        if (owner != DrawerGeometry.Owner.Drawer && change.isConsumed) owner = DrawerGeometry.Owner.Content
        if (owner == DrawerGeometry.Owner.Content) continue
        val delta = change.position - change.previousPosition
        dx += delta.x
        dy += delta.y
        velocity.addPosition(change.uptimeMillis, change.position)
        if (owner == DrawerGeometry.Owner.Undecided) {
            owner = DrawerGeometry.owner(controller.isOpen, state.startX, dx, dy, container, travel)
            if (owner == DrawerGeometry.Owner.Drawer) {
                controller.beginDrag()
                controller.dragBy(dx)
            }
        } else {
            controller.dragBy(delta.x)
        }
        if (owner == DrawerGeometry.Owner.Drawer) change.consume()
    }
}

/** The part of a sideways scroll a child could not use: with the drawer closed and the drag in its zone, it opens it. */
private class LeftoverConnection(
    private val controller: DrawerController,
    private val state: GestureState,
    private val container: Float,
) : NestedScrollConnection {
    private var active = false

    override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
        if (!active || source != NestedScrollSource.UserInput) return Offset.Zero
        controller.dragBy(available.x)
        return Offset(available.x, 0f)
    }

    override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
        if (source != NestedScrollSource.UserInput || available.x <= 0f || controller.isOpen) return Offset.Zero
        if (state.startX > container * DrawerGeometry.OPEN_ZONE_FRACTION) return Offset.Zero
        if (!active) {
            active = true
            controller.beginDrag()
        }
        controller.dragBy(available.x)
        return Offset(available.x, 0f)
    }

    override suspend fun onPostFling(consumed: Velocity, available: Velocity): Velocity {
        if (!active) return Velocity.Zero
        active = false
        controller.endDrag(available.x)
        return available
    }
}
