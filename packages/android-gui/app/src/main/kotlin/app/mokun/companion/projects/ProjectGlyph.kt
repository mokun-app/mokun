package app.mokun.companion.projects

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import app.mokun.design.icons.MokunIcon
import app.mokun.design.tokens.IconSize

/**
 * A project's own icon in its own colour, as the iPhone draws it in lists, chips and rows. [tint] replaces the
 * project colour where a fill sits behind it (a chosen chip). Decorative: the project's name stands beside it.
 */
@Composable
fun ProjectGlyph(icon: String?, color: String?, modifier: Modifier = Modifier, size: Dp = IconSize.prominent, tint: Color? = null) {
    MokunIcon(ProjectAppearance.codePoint(icon), null, modifier, size = size, tint = tint ?: ProjectAppearance.themed(color))
}
