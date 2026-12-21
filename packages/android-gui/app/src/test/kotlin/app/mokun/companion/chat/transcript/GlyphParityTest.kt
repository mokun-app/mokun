package app.mokun.companion.chat.transcript

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** The step icons are the desktop client's own table: a code point here that drifts from it is a wrong icon. */
class GlyphParityTest {
    private val root = generateSequence(File("").absoluteFile) { it.parentFile }.first { File(it, "contracts").isDirectory }

    @Test
    fun `step icon code points equal the desktop glyph table`() {
        val source = File(root, "apps/tauri-gui/src/ui/icons/Icon.tsx").readText()
        val table = Regex("""(\w+): 0x([0-9a-fA-F]+)""").findAll(source.substringAfter("const GLYPHS").substringBefore("};"))
            .associate { it.groupValues[1] to it.groupValues[2].toInt(16) }
        assertTrue("the table was not read", table.size >= 11)
        assertEquals(table, TranscriptGlyphs.stepIcons)
    }
}
