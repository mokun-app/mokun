package app.mokun.design.components

import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/**
 * One tappable line: a minimum of 48 dp, the whole row one accessibility node, a long press for its menu.
 * [selected] draws the raised card the open chat wears in the drawer, [fillInset] in from the row's edges.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun MokunRow(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    onLongClick: (() -> Unit)? = null,
    selected: Boolean = false,
    horizontalPadding: Dp = Space.s24,
    verticalPadding: Dp = Space.s12,
    spacing: Dp = Space.s14,
    fillInset: Dp = Space.s0,
    content: @Composable RowScope.() -> Unit,
) {
    val haptics = LocalHaptics.current
    val shape = RoundedCornerShape(Radius.panel)
    Row(
        modifier
            .padding(horizontal = fillInset)
            .defaultMinSize(minHeight = TouchTarget)
            .let { if (selected) it.opaqueChrome(shape) else it.clip(shape) }
            .let { base -> if (onLongClick != null) base.onSecondaryClick(onLongClick) else base }
            .combinedClickable(
                role = Role.Button,
                onLongClick = onLongClick?.let { handler ->
                    {
                        haptics.perform(Haptic.Press)
                        handler()
                    }
                },
                onClick = {
                    haptics.perform(Haptic.Selection)
                    onClick()
                },
            )
            .padding(horizontal = horizontalPadding - fillInset, vertical = verticalPadding),
        horizontalArrangement = Arrangement.spacedBy(spacing),
        verticalAlignment = Alignment.CenterVertically,
        content = content,
    )
}

/** A section's title: the small muted label, announced as a heading. */
@Composable
fun SectionHeader(title: String, modifier: Modifier = Modifier, horizontalPadding: Dp = Space.s24) {
    Text(
        title,
        modifier
            .semantics { heading() }
            .padding(start = horizontalPadding, end = horizontalPadding, top = Space.s20, bottom = Space.s4),
        style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, MokunTheme.colors.inkMuted),
        maxLines = 1,
    )
}

/** A long press (or a mouse's right button) runs [open]. It adds no accessibility node, so what is inside stays readable part by part. */
@Composable
fun Modifier.onLongPress(open: () -> Unit): Modifier {
    val haptics = LocalHaptics.current
    val opening by rememberUpdatedState(open)
    return onSecondaryClick { opening() }.pointerInput(Unit) {
        detectTapGestures(onLongPress = {
            haptics.perform(Haptic.Press)
            opening()
        })
    }
}

/** A mouse's right button acts like a long press (AND-8); touch and the primary button are left alone. */
fun Modifier.onSecondaryClick(action: () -> Unit): Modifier = pointerInput(action) {
    awaitPointerEventScope {
        while (true) {
            val event = awaitPointerEvent()
            if (event.type == PointerEventType.Press && event.buttons.isSecondaryPressed) {
                event.changes.forEach { it.consume() }
                action()
            }
        }
    }
}
