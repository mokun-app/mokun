package app.mokun.companion.chat.markdown

import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Test

class MarkdownDocumentTest {
    private val answer = "# Title\n\nFirst paragraph with **bold**.\n\nSecond paragraph.\n\nThird"

    @Test
    fun `a growing answer reads only the changed block again`() {
        val doc = MarkdownDocument()
        val before = doc.blocks(answer)
        val readsBefore = InlineMarkdown.parses
        val after = doc.blocks("$answer paragraph grows")
        val reads = InlineMarkdown.parses - readsBefore
        assertEquals(before.size, after.size)
        assertSame(before[0], after[0])
        assertSame(before[1], after[1])
        assertEquals("one block changed, so one inline read", 1, reads)
        assertEquals(1, doc.fullParses)
    }

    @Test
    fun `inline styles come out as runs`() {
        val runs = InlineMarkdown.parse("a **b** *c* `d` ~~e~~ [f](https://x.test)").runs
        assertEquals(listOf("a ", "b", " ", "c", " ", "d", " ", "e", " ", "f"), runs.map { it.text })
        assertEquals(true, runs[1].bold)
        assertEquals(true, runs[3].italic)
        assertEquals(true, runs[5].code)
        assertEquals(true, runs[7].strike)
        assertEquals("https://x.test", runs[9].link)
    }

    @Test
    fun `a numbered link reads as a citation`() {
        assertEquals(true, InlineMarkdown.parse("claim [1](https://x.test)").runs.last().isCitation)
        assertEquals(false, InlineMarkdown.parse("[site](https://x.test)").runs.last().isCitation)
    }

    @Test
    fun `code tint marks comments, quotes and numbers by punctuation`() {
        val code = "x = 42 # note\ns = \"hi\""
        val spans = CodeTint.spans(code, "python").map { code.substring(it.start, it.end) to it.tone }
        assertEquals(listOf("42" to CodeTone.Number, "# note" to CodeTone.Comment, "\"hi\"" to CodeTone.Text), spans)
    }
}
