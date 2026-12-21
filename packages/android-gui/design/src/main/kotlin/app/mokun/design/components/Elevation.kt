package app.mokun.design.components

import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import app.mokun.design.theme.MokunColors
import app.mokun.design.tokens.ElevationLevel
import app.mokun.design.tokens.ShadowLayer

/** The drop shadow of an elevation level: the ambient layer and, when the level has one, the contact layer. */
fun Modifier.mokunElevation(level: ElevationLevel, shape: Shape, colors: MokunColors): Modifier {
    val ambient = layer(this, level.ambient, shape, colors)
    return level.contact?.let { layer(ambient, it, shape, colors) } ?: ambient
}

private fun layer(base: Modifier, layer: ShadowLayer, shape: Shape, colors: MokunColors): Modifier {
    val alpha = if (colors.isDark) layer.darkAlpha else layer.lightAlpha
    val tint = colors.shadowInk.copy(alpha = alpha)
    // Compose draws a blur of twice the elevation; the CSS blur radius of the token is the diameter.
    return base.shadow(layer.blur.dp / 2, shape, clip = false, ambientColor = tint, spotColor = tint)
}
