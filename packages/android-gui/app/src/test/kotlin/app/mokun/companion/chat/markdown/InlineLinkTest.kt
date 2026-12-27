package app.mokun.companion.chat.markdown

import kotlin.test.Test
import kotlin.test.assertEquals

class InlineLinkTest {
    private fun links(text: String) = InlineMarkdown.parse(text).runs.filter { it.link != null }.map { it.text to it.link }

    @Test
    fun `a source number the phone cannot open reads as its plain number`() {
        val read = InlineMarkdown.parse("Soil [1](<file:///work/atlas/soil.pdf>) and light [2](<https://example.com/a>) and water [3](notes.md)")
        assertEquals("Soil [1] and light 2 and water [3]", read.plain)
        assertEquals(listOf("2" to "https://example.com/a"), read.runs.filter { it.link != null }.map { it.text to it.link })
    }

    @Test
    fun `a named file link still opens and a scheme the phone lacks reads as words`() {
        assertEquals(listOf("the plan" to "docs/plan.md"), links("See [the plan](docs/plan.md) or [the run](mokun://run/1)"))
        assertEquals("See the plan or the run", InlineMarkdown.parse("See [the plan](docs/plan.md) or [the run](mokun://run/1)").plain)
    }
}
