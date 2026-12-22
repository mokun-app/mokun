package app.mokun.companion.browser

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import app.mokun.kit.browser.AgentGeometry
import app.mokun.kit.browser.Pt
import app.mokun.kit.browser.Sz
import app.mokun.kit.browser.ViewportMapping

/** The page's picture, fitted into the area, and the touches on it. */
@Composable
internal fun BrowserSurface(ui: BrowserUi, model: BrowserViewModel) {
    var container by remember { mutableStateOf(Sz.Zero) }
    val density = LocalDensity.current.density
    Box(
        Modifier.fillMaxSize().testTag("BrowserSurface")
            .onSizeChanged {
                container = Sz(it.width.toDouble(), it.height.toDouble())
                model.resize(Sz(it.width / density.toDouble(), it.height / density.toDouble()), density.toDouble())
            }
            .pointerInput(model) { touches(model) { container } },
    ) {
        val image = ui.image
        if (image != null) {
            val bitmap = remember(image) { image.bitmap.asImageBitmap() }
            Canvas(Modifier.fillMaxSize()) {
                val rect = ViewportMapping.imageRect(Sz(size.width.toDouble(), size.height.toDouble()), Sz(image.meta.width.toDouble(), image.meta.height.toDouble()))
                drawImage(bitmap, dstOffset = IntOffset(rect.x.toInt(), rect.y.toInt()), dstSize = IntSize(rect.width.toInt(), rect.height.toInt()), srcSize = IntSize(bitmap.width, bitmap.height))
            }
            val state = ui.state
            val intent = state?.agentIntent?.takeIf { AgentGeometry.isFresh(it.ageMs, it.tabId, state.activeTabId) }
            val viewport = Sz(state?.viewportWidth ?: image.meta.width.toDouble(), state?.viewportHeight ?: image.meta.height.toDouble())
            val rect = ViewportMapping.imageRect(container, Sz(image.meta.width.toDouble(), image.meta.height.toDouble()))
            BrowserAgentOverlay(intent, state?.userDriving == true, rect, viewport)
        }
    }
}

/** Tap, long press (a right click) and pan (wheel steps while the finger moves), classified like the iPhone's surface. */
private suspend fun androidx.compose.ui.input.pointer.PointerInputScope.touches(model: BrowserViewModel, container: () -> Sz) {
    awaitEachGesture {
        val down = awaitFirstDown()
        var last = down.position
        var panning = false
        while (true) {
            val change = awaitPointerEventChange() ?: return@awaitEachGesture
            val travel = ViewportMapping.travel((change.position.x - down.position.x).toDouble(), (change.position.y - down.position.y).toDouble())
            if (change.changedToUp()) {
                if (!panning) {
                    val seconds = (change.uptimeMillis - down.uptimeMillis) / 1000.0
                    val at = Pt(down.position.x.toDouble(), down.position.y.toDouble())
                    when (ViewportMapping.classify(travel, seconds)) {
                        ViewportMapping.Touch.Tap -> model.tap(at, container())
                        ViewportMapping.Touch.LongPress -> model.longPress(at, container())
                        ViewportMapping.Touch.Pan -> Unit
                    }
                }
                return@awaitEachGesture
            }
            if (!panning && travel > ViewportMapping.TAP_SLOP) panning = true
            if (panning) {
                val step = change.position - last
                model.pan(Pt(change.position.x.toDouble(), change.position.y.toDouble()), Sz(step.x.toDouble(), step.y.toDouble()), container())
                last = change.position
                change.consume()
            }
        }
    }
}

private suspend fun androidx.compose.ui.input.pointer.AwaitPointerEventScope.awaitPointerEventChange() =
    awaitPointerEvent().changes.firstOrNull()

