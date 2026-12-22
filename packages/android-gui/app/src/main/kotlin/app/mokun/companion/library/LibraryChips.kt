package app.mokun.companion.library

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.design.haptics.Haptic
import app.mokun.design.haptics.LocalHaptics
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The visible height of a chip, the iPhone's; its touch target stays [TouchTarget]. */
private val ChipHeight = 32.dp

/**
 * A filter chip: a capsule that fills with the accent when chosen. [glyph] draws before the text in [glyphTint]
 * (the chosen chip draws it in the ink on the fill); [removeLabel] adds the cross of a chosen project and
 * names what a tap on it does.
 */
@Composable
internal fun LibraryChip(
    text: String,
    selected: Boolean,
    modifier: Modifier = Modifier,
    glyph: (@Composable (Color) -> Unit)? = null,
    removeLabel: String? = null,
    onClick: () -> Unit,
) {
    val colors = MokunTheme.colors
    val haptics = LocalHaptics.current
    val ink = if (selected) colors.onAccent else colors.ink
    val fill = if (selected) {
        Modifier.background(Brush.verticalGradient(listOf(Color(colors.roles.accentFillTop), Color(colors.roles.accentFillBottom))), CircleShape)
    } else {
        Modifier.background(colors.panelBackground, CircleShape).border(1.dp, colors.borderSoft, CircleShape)
    }
    Box(
        modifier.defaultMinSize(minHeight = TouchTarget).semantics { this.selected = selected }.clickable(onClickLabel = removeLabel, role = Role.Button) {
            haptics.perform(Haptic.Selection)
            onClick()
        },
        contentAlignment = Alignment.Center,
    ) {
        Row(
            Modifier.defaultMinSize(minHeight = ChipHeight).then(fill).padding(horizontal = Space.s12),
            horizontalArrangement = Arrangement.spacedBy(Space.s6),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            glyph?.invoke(ink)
            Text(text, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, ink), maxLines = 1)
            if (removeLabel != null) MokunIcon(AppGlyphs.Close, null, size = IconSize.caption, tint = ink)
        }
    }
}
