package app.mokun.design.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.ElevationLevel
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Opacity
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The visible side of a header disc, the iPhone's; its touch target stays [TouchTarget]. */
val ChromeSide = 44.dp

/** The opaque disc or pill every control over content sits on: panel fill, soft border, raised shadow. */
@Composable
fun Modifier.opaqueChrome(shape: Shape = CircleShape): Modifier {
    val colors = MokunTheme.colors
    return mokunElevation(ElevationLevel.RAISED, shape, colors)
        .background(colors.panelBackground, shape)
        .border(1.dp, colors.borderSoft, shape)
        .clip(shape)
}

/** A round header button with one glyph, a pill when [width] is more than its height. [selected] is announced, for a toggle. */
@Composable
fun ChromeButton(glyph: Int, description: String, onClick: () -> Unit, modifier: Modifier = Modifier, selected: Boolean? = null, enabled: Boolean = true, width: Dp = ChromeSide) {
    val haptics = LocalHaptics.current
    Box(modifier.size(width + TouchTarget - ChromeSide, TouchTarget).alpha(if (enabled) 1f else Opacity.faint), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(width, ChromeSide).opaqueChrome()
                .clickable(enabled = enabled, role = Role.Button) {
                    haptics.perform(Haptic.Tap)
                    onClick()
                }
                .semantics {
                    contentDescription = description
                    if (selected != null) this.selected = selected
                },
            contentAlignment = Alignment.Center,
        ) { MokunIcon(glyph, null, size = IconSize.prominent, tint = if (selected == false) MokunTheme.colors.inkSecondary else MokunTheme.colors.ink) }
    }
}

/** A header button in words ("Done", "Cancel"), as a pill of the same height as [ChromeButton]. */
@Composable
fun ChromePill(text: String, onClick: () -> Unit, modifier: Modifier = Modifier, strong: Boolean = false, enabled: Boolean = true) {
    val haptics = LocalHaptics.current
    Box(modifier.defaultMinSize(minHeight = TouchTarget).alpha(if (enabled) 1f else Opacity.faint), contentAlignment = Alignment.Center) {
        Box(
            Modifier.defaultMinSize(minWidth = TouchTarget, minHeight = ChromeSide).opaqueChrome()
                .clickable(enabled = enabled, role = Role.Button) {
                    haptics.perform(Haptic.Tap)
                    onClick()
                }
                .padding(horizontal = Space.s16),
            contentAlignment = Alignment.Center,
        ) { Text(text, style = MokunText.chrome(TypeSize.body, if (strong) FontWeight.SemiBold else FontWeight.Medium, MokunTheme.colors.ink), maxLines = 1) }
    }
}
