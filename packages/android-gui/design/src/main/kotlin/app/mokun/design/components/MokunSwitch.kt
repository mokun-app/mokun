package app.mokun.design.components

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Opacity

private val TrackWidth = 62.dp
private val TrackHeight = 28.dp
private val KnobWidth = 38.dp
private val Inset = 2.dp

/**
 * The switch, ink on the ground when on, like the iPhone's. Without [onChange] it only shows the state and its
 * row takes the touch and speaks for it.
 */
@Composable
fun MokunSwitch(on: Boolean, modifier: Modifier = Modifier, enabled: Boolean = true, onChange: ((Boolean) -> Unit)? = null) {
    val colors = MokunTheme.colors
    val track = animateColorAsState(if (on) colors.ink else colors.border, label = "track").value
    val x = animateDpAsState(if (on) TrackWidth - KnobWidth - Inset * 2 else 0.dp, label = "knob").value
    Box(
        modifier
            .let { if (onChange != null) it.toggleable(on, enabled = enabled, role = Role.Switch, onValueChange = onChange) else it }
            .alpha(if (enabled) 1f else Opacity.faint)
            .size(TrackWidth, TrackHeight).background(track, CircleShape).padding(Inset),
        contentAlignment = Alignment.CenterStart,
    ) { Box(Modifier.offset { androidx.compose.ui.unit.IntOffset(x.roundToPx(), 0) }.size(KnobWidth, TrackHeight - Inset * 2).background(colors.panelBackground, CircleShape)) }
}
