package app.mokun.companion.shell

import android.os.Build
import androidx.activity.BackEventCompat
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.PredictiveBackHandler
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import app.mokun.companion.navigation.DrawerController
import kotlinx.coroutines.CancellationException

/**
 * Back, in the order of D10: a dialog or sheet closes with its own window; then the drawer's page (or its
 * search), then the drawer, then the app leaves. The drawer is scrubbed shut under the finger.
 *
 * With gesture navigation the system takes every swipe from the screen's edge as Back, also the one that is
 * meant to pull the drawer in. So a swipe from the left edge opens a closed drawer under the finger; a swipe
 * from the right edge and the Back button leave the app.
 */
@Composable
internal fun ShellBackHandler(state: ShellState, controller: DrawerController) {
    val activity = LocalActivity.current
    PredictiveBackHandler { events ->
        val back = if (controller.isOpen) DrawerBack(state, controller) else ChatBack(controller) { activity?.moveTaskToBack(true) }
        try {
            events.collect(back::follow)
            back.finish()
        } catch (cancelled: CancellationException) {
            back.cancel()
            throw cancelled
        }
    }
}

/** One Back, from the first sign of it to its end. A Back that is no swipe only finishes. */
private interface BackStep {
    fun follow(event: BackEventCompat)

    fun finish()

    fun cancel()
}

/** Back in the open drawer: out of a page or a search first, then the drawer itself. */
private class DrawerBack(private val state: ShellState, private val controller: DrawerController) : BackStep {
    private val route = state.vm.route.value
    private val searching = state.drawerVm.query.value.isNotEmpty()
    private val closes = route == DrawerRoute.Root && !searching

    override fun follow(event: BackEventCompat) {
        if (closes) controller.scrubTo(1f - event.progress)
    }

    override fun finish() = when {
        closes -> controller.close()
        route == DrawerRoute.Root -> state.drawerVm.query.value = ""
        else -> state.vm.setRoute(route.parent)
    }

    override fun cancel() = controller.open()
}

/** Back in the chat: a swipe from the left edge pulls the drawer in, every other one leaves. */
private class ChatBack(private val controller: DrawerController, private val leave: () -> Unit) : BackStep {
    private var pulling = false

    override fun follow(event: BackEventCompat) {
        if (event.swipeEdge != BackEventCompat.EDGE_LEFT) return
        pulling = true
        controller.scrubTo(event.touchX / controller.widthPx)
    }

    override fun finish() = if (pulling) controller.open() else leave()

    override fun cancel() {
        if (pulling) controller.close()
    }
}

/**
 * Before Android 14 a Back swipe does not say which edge it came from, so the middle of the left edge is kept
 * for the drawer there: the system hands an app at most 200 dp of an edge.
 */
@Composable
internal fun Modifier.keepsLeftEdge(controller: DrawerController): Modifier {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE || controller.isOpen) return this
    val half = with(LocalDensity.current) { KEPT_EDGE.toPx() } / 2
    return systemGestureExclusion { Rect(0f, it.size.height / 2f - half, half, it.size.height / 2f + half) }
}

/** @provenance external */
private val KEPT_EDGE = 200.dp
