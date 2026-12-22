package app.mokun.companion.files

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import app.mokun.companion.R

/** The pure arithmetic of a pinch: how far the picture may be zoomed and where it may be moved. */
internal object ZoomLimits {
    const val MIN = 1f
    const val MAX = 6f

    /** What a double tap goes to from [current]: in when at rest, back to rest otherwise. */
    const val TAP = 3f

    fun clamp(scale: Float): Float = scale.coerceIn(MIN, MAX)

    /** The offset that keeps a picture [scale] times its box [width] x [height] covering the box. */
    fun clampOffset(offset: Offset, scale: Float, width: Float, height: Float): Offset {
        val maxX = width * (scale - 1f) / 2f
        val maxY = height * (scale - 1f) / 2f
        return Offset(offset.x.coerceIn(-maxX, maxX), offset.y.coerceIn(-maxY, maxY))
    }

    fun afterDoubleTap(current: Float): Float = if (current > MIN) MIN else TAP
}

/** A picture that pinches, drags and double-taps; its zoom is also reachable as two accessibility actions. */
@Composable
internal fun ZoomableImage(bitmap: Bitmap, description: String, modifier: Modifier = Modifier) {
    var scale by remember(bitmap) { mutableFloatStateOf(1f) }
    var offset by remember(bitmap) { mutableStateOf(Offset.Zero) }
    var box by remember { mutableStateOf(Offset.Zero) }
    val zoomIn = stringResource(R.string.files_zoom_in)
    val zoomOut = stringResource(R.string.files_zoom_out)
    fun setScale(next: Float) {
        scale = ZoomLimits.clamp(next)
        offset = ZoomLimits.clampOffset(offset, scale, box.x, box.y)
    }
    Box(
        modifier
            .fillMaxSize()
            .clipToBounds()
            .testTag("ZoomableImage")
            .semantics {
                contentDescription = description
                customActions = listOf(
                    CustomAccessibilityAction(zoomIn) { setScale(scale * 2f); true },
                    CustomAccessibilityAction(zoomOut) { setScale(scale / 2f); true },
                )
            }
            .pointerInput(bitmap) {
                detectTransformGestures { _, pan, zoom, _ ->
                    box = Offset(size.width.toFloat(), size.height.toFloat())
                    scale = ZoomLimits.clamp(scale * zoom)
                    offset = ZoomLimits.clampOffset(offset + pan * scale, scale, box.x, box.y)
                }
            }
            .pointerInput(bitmap) {
                detectTapGestures(onDoubleTap = {
                    box = Offset(size.width.toFloat(), size.height.toFloat())
                    setScale(ZoomLimits.afterDoubleTap(scale))
                })
            },
        contentAlignment = Alignment.Center,
    ) {
        Image(
            bitmap = bitmap.asImageBitmap(),
            contentDescription = null,
            contentScale = ContentScale.Fit,
            modifier = Modifier.fillMaxSize().graphicsLayer {
                scaleX = scale
                scaleY = scale
                translationX = offset.x
                translationY = offset.y
            },
        )
    }
}
