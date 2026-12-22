package app.mokun.companion.library

import app.mokun.design.icons.AppGlyphs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotEquals

class LibraryGlyphsTest {
    @Test
    fun `a web page is a compass and a picture is a picture`() {
        assertEquals(AppGlyphs.Compass, LibraryGlyphs.forPath("artifacts/index.html"))
        assertEquals(AppGlyphs.Image, LibraryGlyphs.forPath("library/map.PNG"))
    }

    @Test
    fun `families with their own glyph do not share the plain file`() {
        for (path in listOf("a.xlsx", "a.pptx", "a.kt", "a.zip", "a.mp3", "a.mp4", "a.json", "a.md")) {
            assertNotEquals(AppGlyphs.File, LibraryGlyphs.forPath(path), path)
        }
        assertEquals(AppGlyphs.File, LibraryGlyphs.forPath("notes.unknownext"))
    }
}
