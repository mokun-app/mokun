package app.mokun.companion.chat.composer

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget

/** One round control of the bar: a 48 dp target around a 40 dp circle. */
@Composable
private fun RoundControl(description: String, onClick: () -> Unit, modifier: Modifier = Modifier, enabled: Boolean = true, content: @Composable () -> Unit) {
    Box(
        modifier
            .size(TouchTarget)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = description },
        contentAlignment = Alignment.Center,
    ) { content() }
}

/** The plus circle that opens the sheet; a spinner while a file uploads. */
@Composable
internal fun PlusControl(uploading: Boolean, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    RoundControl(stringResource(R.string.composer_add), onClick, Modifier.testTag("ComposerPlus")) {
        Box(
            Modifier.size(TouchTarget).clip(CircleShape).background(colors.panelBackground).border(BorderStroke(1.dp, colors.borderSoft), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            if (uploading) CircularProgressIndicator(Modifier.size(IconSize.large), strokeWidth = 2.dp, color = colors.ink)
            else MokunIcon(AppGlyphs.Plus, null, size = IconSize.empty)
        }
    }
}

/** The end of the capsule by the button table: send, send beside stop, stop, or nothing. */
@Composable
internal fun TrailingControls(trailing: Trailing, editing: Boolean, generating: Boolean, onSend: () -> Unit, onStop: () -> Unit) {
    val colors = MokunTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s0)) {
        if (trailing == Trailing.SendAndStop) {
            RoundControl(stringResource(R.string.composer_stop), onStop, Modifier.testTag("ComposerStop")) {
                Box(Modifier.size(CONTROL).border(BorderStroke(1.dp, colors.borderSoft), CircleShape), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(STOP_SQUARE).background(colors.ink, RoundedCornerShape(Radius.badge)))
                }
            }
        }
        if (trailing == Trailing.Send || trailing == Trailing.SendAndStop) {
            val label = when {
                editing -> R.string.composer_save_edit
                generating -> R.string.composer_send_steer
                else -> R.string.composer_send
            }
            RoundControl(stringResource(label), onSend, Modifier.testTag("ComposerSend")) {
                Box(Modifier.size(CONTROL).background(colors.accentFill, CircleShape), contentAlignment = Alignment.Center) {
                    MokunIcon(if (editing) AppGlyphs.Check else ComposerGlyphs.ArrowUp, null, size = IconSize.control, tint = colors.onAccent)
                }
            }
        }
        if (trailing == Trailing.Stop) {
            RoundControl(stringResource(R.string.composer_stop), onStop, Modifier.testTag("ComposerStop")) {
                Box(Modifier.size(CONTROL).background(colors.accentFill, CircleShape), contentAlignment = Alignment.Center) {
                    Box(Modifier.size(STOP_SQUARE).background(colors.onAccent, RoundedCornerShape(Radius.badge)))
                }
            }
        }
    }
}

/** The capsule around the field and the trailing controls. */
@Composable
internal fun Capsule(modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(CAPSULE_RADIUS)
    Row(
        modifier
            .heightIn(min = TouchTarget)
            .background(colors.panelBackground, shape)
            .border(BorderStroke(1.dp, colors.borderSoft), shape)
            .padding(start = Space.s16, end = Space.s4),
        verticalAlignment = Alignment.Bottom,
    ) { content() }
}

/** The circle inside a 48 dp target. @provenance design */
private val CONTROL = 36.dp

/** The stop sign's square. @provenance design */
private val STOP_SQUARE = 14.dp

/** Half a one-line capsule: a pill on one line, evenly rounded as the field grows. @provenance design */
private val CAPSULE_RADIUS = 24.dp
