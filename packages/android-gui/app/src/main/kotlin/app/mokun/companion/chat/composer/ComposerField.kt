package app.mokun.companion.chat.composer

import android.net.Uri
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.content.MediaType
import androidx.compose.foundation.content.ReceiveContentListener
import androidx.compose.foundation.content.TransferableContent
import androidx.compose.foundation.content.consume
import androidx.compose.foundation.content.contentReceiver
import androidx.compose.foundation.content.hasMediaType
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.input.TextFieldLineLimits
import androidx.compose.foundation.text.input.TextFieldState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusState
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.TypeSize
import kotlin.math.abs

/** The field's size rules, as plain numbers. */
internal object ComposerFieldRules {
    /** The field grows with the text up to this share of the window, then scrolls inside. @provenance design */
    const val MAX_HEIGHT_SHARE = 0.30f

    /** Used when the window's height is not known. @provenance design */
    const val FALLBACK_LINES = 5

    fun maxHeight(windowHeight: Dp): Dp = windowHeight * MAX_HEIGHT_SHARE

    /** A downward drag that hides the keyboard: far enough, more down than across, and quick. @provenance design */
    const val SWIPE_MIN_DISTANCE = 24f

    /** @provenance design */
    const val SWIPE_MIN_VELOCITY = 300f

    fun isDismissSwipe(dx: Float, dy: Float, velocityY: Float): Boolean =
        dy >= SWIPE_MIN_DISTANCE && dy > abs(dx) && velocityY >= SWIPE_MIN_VELOCITY
}

@OptIn(ExperimentalFoundationApi::class)
/**
 * The composer's text field. The text lives in the model's [TextFieldState], so the IME's composing text and
 * the cursor survive recomposition. A picture pasted or sent from the keyboard goes to [onImages]. A quick
 * swipe down hides the keyboard.
 */
@Composable
internal fun ComposerField(
    state: TextFieldState,
    placeholder: String,
    onTyped: (String) -> Unit,
    onImages: (List<Uri>) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = MokunTheme.colors
    val typed by rememberUpdatedState(onTyped)
    val images by rememberUpdatedState(onImages)
    val focus = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val windowHeight = with(LocalDensity.current) { LocalWindowInfo.current.containerSize.height.toDp() }
    LaunchedEffect(state) { snapshotFlow { state.text.toString() }.collect { typed(it) } }
    Box(
        modifier
            .heightIn(max = if (windowHeight > 0.dp) ComposerFieldRules.maxHeight(windowHeight) else LINE_GUESS * ComposerFieldRules.FALLBACK_LINES)
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    val tracker = VelocityTracker()
                    var total = Offset.Zero
                    tracker.addPosition(down.uptimeMillis, down.position)
                    while (true) {
                        val event = awaitPointerEvent(PointerEventPass.Initial)
                        val change = event.changes.firstOrNull { it.id == down.id } ?: break
                        tracker.addPosition(change.uptimeMillis, change.position)
                        total += change.positionChange()
                        if (change.changedToUp()) {
                            if (ComposerFieldRules.isDismissSwipe(total.x, total.y, tracker.calculateVelocity().y)) {
                                keyboard?.hide()
                                focus.clearFocus()
                            }
                            break
                        }
                    }
                }
            },
    ) {
        BasicTextField(
            state = state,
            modifier = Modifier
                .testTag("ComposerField")
                .contentReceiver(
                    object : ReceiveContentListener {
                        override fun onReceive(transferableContent: TransferableContent): TransferableContent? {
                            if (!transferableContent.hasMediaType(MediaType.Image)) return transferableContent
                            val uris = ArrayList<Uri>()
                            val rest = transferableContent.consume { item ->
                                val uri = item.uri
                                if (uri != null) uris += uri
                                uri != null
                            }
                            if (uris.isNotEmpty()) images(uris)
                            return rest
                        }
                    },
                ),
            textStyle = MokunText.chrome(TypeSize.callout),
            cursorBrush = SolidColor(colors.ink),
            lineLimits = TextFieldLineLimits.MultiLine(minHeightInLines = 1),
            decorator = { inner ->
                Box {
                    if (state.text.isEmpty()) {
                        Text(placeholder, style = MokunText.chrome(TypeSize.callout, color = colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    inner()
                }
            },
        )
    }
}

/** A line of the field's text at the default size, for the fallback cap only. @provenance design */
private val LINE_GUESS = 24.dp
