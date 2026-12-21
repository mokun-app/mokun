package app.mokun.companion.projects

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.Dp
import app.mokun.design.icons.MokunIcon
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space

/** A project's own glyph on a tile of its colour; decorative, the name beside it is what a screen reader says. */
@Composable
fun ProjectBadge(icon: String?, color: String?, modifier: Modifier = Modifier, side: Dp = Space.s48 - Space.s8, glyph: Dp = IconSize.large) {
    val tint = ProjectAppearance.themed(color)
    Box(modifier.size(side).background(tint.copy(alpha = TILE_ALPHA), RoundedCornerShape(Radius.panel)), contentAlignment = Alignment.Center) {
        MokunIcon(ProjectAppearance.codePoint(icon), null, size = glyph, tint = tint)
    }
}

/** Fraction of the project colour the tile shows behind its glyph. @provenance design */
private const val TILE_ALPHA = 0.16f
