package app.mokun.design.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember

/** Material 3 as behaviour only (fields, sheets, semantics): its scheme is filled from our palette, never the wallpaper. */
@Composable
public fun MokunTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    increasedContrast: Boolean = false,
    content: @Composable () -> Unit,
) {
    val colors = remember(darkTheme, increasedContrast) { MokunColors.of(darkTheme, increasedContrast) }
    CompositionLocalProvider(LocalMokunColors provides colors) {
        MaterialTheme(colorScheme = colors.toMaterialScheme(), typography = MokunTypography, content = content)
    }
}

/** The theme's colours, for a composable reading `MokunTheme.colors.ink`. */
public object MokunTheme {
    public val colors: MokunColors
        @Composable get() = LocalMokunColors.current
}

private fun MokunColors.toMaterialScheme() = if (isDark) {
    darkColorScheme(
        primary = accentFill, onPrimary = onAccent, background = windowBackground, onBackground = ink,
        surface = panelBackground, onSurface = ink, surfaceVariant = panelMuted, onSurfaceVariant = inkSecondary,
        outline = border, outlineVariant = borderSoft, error = danger, scrim = scrim,
    )
} else {
    lightColorScheme(
        primary = accentFill, onPrimary = onAccent, background = windowBackground, onBackground = ink,
        surface = panelBackground, onSurface = ink, surfaceVariant = panelMuted, onSurfaceVariant = inkSecondary,
        outline = border, outlineVariant = borderSoft, error = danger, scrim = scrim,
    )
}
