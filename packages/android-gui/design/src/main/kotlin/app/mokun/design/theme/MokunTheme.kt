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

/** Every role Material's own components paint with, so none of them falls back to Material's stock purple. */
private fun MokunColors.toMaterialScheme() = (if (isDark) darkColorScheme() else lightColorScheme()).copy(
    primary = accentFill, onPrimary = onAccent, primaryContainer = panelMuted, onPrimaryContainer = ink, inversePrimary = accentFill,
    secondary = accentFill, onSecondary = onAccent, secondaryContainer = panelMuted, onSecondaryContainer = ink,
    tertiary = accentFill, onTertiary = onAccent, tertiaryContainer = panelMuted, onTertiaryContainer = ink,
    background = windowBackground, onBackground = ink,
    surface = panelBackground, onSurface = ink, surfaceVariant = panelMuted, onSurfaceVariant = inkSecondary, surfaceTint = panelBackground,
    surfaceBright = panelBackground, surfaceDim = panelMuted, surfaceContainerLowest = panelBackground, surfaceContainerLow = panelBackground,
    surfaceContainer = panelBackground, surfaceContainerHigh = panelBackground, surfaceContainerHighest = panelMuted,
    outline = border, outlineVariant = borderSoft, error = danger, scrim = scrim,
)
