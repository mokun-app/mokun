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
import kotlinx.coroutines.flow.Flow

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
        if (controller.isOpen) backInDrawer(state, controller, events)
        else backFromChat(controller, events) { activity?.moveTaskToBack(true) }
    }
}

private suspend fun backInDrawer(state: ShellState, controller: DrawerController, events: Flow<BackEventCompat>) {
    val route = state.vm.route.value
    val searching = state.drawerVm.query.value.isNotEmpty()
    try {
        if (route != DrawerRoute.Root || searching) {
            events.collect { }
            if (searching && route == DrawerRoute.Root) state.drawerVm.query.value = "" else state.vm.setRoute(route.parent)
        } else {
            events.collect { controller.scrubTo(1f - it.progress) }
            controller.close()
        }
    } catch (cancelled: CancellationException) {
        controller.open()
        throw cancelled
    }
}

/** [leave] runs for every Back that is not a swipe from the left edge; the Back button reports no swipe at all. */
private suspend fun backFromChat(controller: DrawerController, events: Flow<BackEventCompat>, leave: () -> Unit) {
    var pulling = false
    try {
        events.collect {
            if (it.swipeEdge != BackEventCompat.EDGE_LEFT) return@collect
            pulling = true
            controller.scrubTo(it.touchX / controller.widthPx)
        }
        if (pulling) controller.open() else leave()
    } catch (cancelled: CancellationException) {
        if (pulling) controller.close()
        throw cancelled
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
