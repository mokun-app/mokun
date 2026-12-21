package app.mokun.design

import androidx.compose.ui.graphics.Color
import app.mokun.design.icons.UiActionTable
import app.mokun.design.icons.UiGlyphTable
import app.mokun.design.theme.MokunColors
import app.mokun.design.tokens.DarkPalette
import app.mokun.design.tokens.LightPalette
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals
import kotlin.test.assertTrue

class MokunColorsTest {
    @Test
    fun readsTheGeneratedRolesOfEachMode() {
        assertEquals(Color(LightPalette.windowBackground), MokunColors.of(darkTheme = false, increasedContrast = false).windowBackground)
        assertEquals(Color(DarkPalette.ink), MokunColors.of(darkTheme = true, increasedContrast = false).ink)
        assertNotEquals(
            MokunColors.of(darkTheme = false, increasedContrast = false).windowBackground,
            MokunColors.of(darkTheme = true, increasedContrast = false).windowBackground,
        )
    }

    @Test
    fun increasedContrastPullsSecondaryInkToPrimaryInk() {
        val colors = MokunColors.of(darkTheme = false, increasedContrast = true)
        assertEquals(colors.ink, colors.inkSecondary)
        val normal = MokunColors.of(darkTheme = false, increasedContrast = false)
        assertNotEquals(normal.ink, normal.inkSecondary)
    }

    @Test
    fun hasAGlyphForEveryActionAndToggledState() {
        assertTrue(UiActionTable.isNotEmpty() && UiGlyphTable.isNotEmpty())
        for ((id, spec) in UiActionTable) {
            assertTrue(spec.rest.codePoint in 0xE000..0xF8FF, "$id rests on a private-use Phosphor codepoint")
            spec.on?.let { assertTrue(it.codePoint in 0xE000..0xF8FF, "$id toggled state") }
        }
    }
}
