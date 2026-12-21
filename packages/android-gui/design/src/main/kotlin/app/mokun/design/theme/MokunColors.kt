package app.mokun.design.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import app.mokun.design.tokens.DarkIncreasedContrastPalette
import app.mokun.design.tokens.DarkInteraction
import app.mokun.design.tokens.DarkPalette
import app.mokun.design.tokens.DarkTints
import app.mokun.design.tokens.InteractionLayers
import app.mokun.design.tokens.LightIncreasedContrastPalette
import app.mokun.design.tokens.LightInteraction
import app.mokun.design.tokens.LightPalette
import app.mokun.design.tokens.LightTints
import app.mokun.design.tokens.PaletteRoles
import app.mokun.design.tokens.TintColors

/** The palette roles of one mode as Compose colours, read from the generated tokens only. */
@Immutable
public class MokunColors internal constructor(
    public val roles: PaletteRoles,
    public val interaction: InteractionLayers,
    public val tints: TintColors,
    public val isDark: Boolean,
) {
    public val windowBackground: Color = Color(roles.windowBackground)
    public val panelBackground: Color = Color(roles.panelBackground)
    public val panelMuted: Color = Color(roles.panelMuted)
    public val chromeFill: Color = Color(roles.chromeFill)
    public val chromeRaised: Color = Color(roles.chromeRaised)
    public val sidebarBackground: Color = Color(roles.sidebarBackground)
    public val rowSelectedFill: Color = Color(roles.rowSelectedFill)
    public val border: Color = Color(roles.border)
    public val borderSoft: Color = Color(roles.borderSoft)
    public val accent: Color = Color(roles.accent)
    public val accentFill: Color = Color(roles.accentFill)
    public val onAccent: Color = Color(roles.onAccent)
    public val success: Color = Color(roles.success)
    public val danger: Color = Color(roles.danger)
    public val warning: Color = Color(roles.warning)
    public val ink: Color = Color(roles.ink)
    public val inkSecondary: Color = Color(roles.inkSecondary)
    public val inkMuted: Color = Color(roles.inkMuted)
    public val railInk: Color = Color(roles.railInk)
    public val inlineCodeFill: Color = Color(roles.inlineCodeFill)
    public val shadowInk: Color = Color(roles.shadowInk)
    public val scrim: Color = Color(roles.scrim)

    public companion object {
        public fun of(darkTheme: Boolean, increasedContrast: Boolean): MokunColors = when {
            darkTheme -> MokunColors(
                if (increasedContrast) DarkIncreasedContrastPalette else DarkPalette,
                DarkInteraction,
                DarkTints,
                isDark = true,
            )
            else -> MokunColors(
                if (increasedContrast) LightIncreasedContrastPalette else LightPalette,
                LightInteraction,
                LightTints,
                isDark = false,
            )
        }
    }
}

/** The colours of the nearest `MokunTheme`; reading outside one is a bug, so there is no default. */
public val LocalMokunColors: androidx.compose.runtime.ProvidableCompositionLocal<MokunColors> =
    staticCompositionLocalOf { error("MokunTheme is missing") }
