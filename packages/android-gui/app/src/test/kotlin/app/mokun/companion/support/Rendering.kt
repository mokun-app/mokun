package app.mokun.companion.support

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import app.mokun.design.theme.MokunTheme

/** The app's theme at a given look: dark or light, a font scale of 1 or 2 (the 200 % case of the checklist). */
@Composable
fun ThemedForTest(dark: Boolean = false, fontScale: Float = 1f, content: @Composable () -> Unit) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, fontScale)) {
        MokunTheme(darkTheme = dark) { content() }
    }
}
