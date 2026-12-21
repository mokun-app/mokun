package app.mokun.design.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.unit.dp
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.ElevationLevel

/**
 * A raised panel over content: panel fill, soft border, floating shadow. The connection capsule and its
 * card are cut from it, so the shape alone tells them apart.
 */
@Composable
fun FloatingSurface(shape: Shape, modifier: Modifier = Modifier, content: @Composable () -> Unit) {
    val colors = MokunTheme.colors
    Box(
        modifier
            .mokunElevation(ElevationLevel.FLOAT, shape, colors)
            .background(colors.panelBackground, shape)
            .border(1.dp, colors.borderSoft, shape),
    ) { content() }
}
