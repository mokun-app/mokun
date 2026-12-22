package app.mokun.companion.projects

import androidx.compose.ui.graphics.Color
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class ProjectAppearanceTest {
    @Test
    fun `the palette is the iPhone's in light and dark`() {
        assertEquals(Color(0xFFBD7A2E), ProjectAppearance.color("amber", dark = false))
        assertEquals(Color(0xFFE29252), ProjectAppearance.color("amber", dark = true))
        assertEquals(Color(0xFF3B948F), ProjectAppearance.color("teal", dark = false))
        assertNull(ProjectAppearance.color("chartreuse", dark = false))
    }

    @Test
    fun `an icon the build does not know draws the folder`() {
        assertEquals(0xE24A, ProjectAppearance.codePoint("no-such-icon"))
        assertEquals(0xE24A, ProjectAppearance.codePoint(null))
        assertEquals(0xE3FE, ProjectAppearance.codePoint("rocket-launch"))
    }
}
