package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class SpeechTextTest {
    @Test
    fun stripsEmphasisCodeTicksAndLinkAddresses() {
        val spoken = SpeechText.fromMarkdown("This is **bold**, _slanted_ and `code` with a [link](https://example.org/a_b) here.")
        assertEquals("This is bold, slanted and code with a link here.", spoken)
    }

    @Test
    fun keepsUnderscoresInsideWordsAndDropsBareAddresses() {
        assertEquals("Call snake_case now see", SpeechText.fromMarkdown("Call snake_case now see https://example.org/x"))
    }

    @Test
    fun leavesOutCodeFormulasAndDiagrams() {
        val md = "First.\n\n```kotlin\nval x = 1\n```\n\n$$\nx^2\n$$\n\n```mermaid\ngraph TD\n```\n\nLast."
        assertEquals("First.\nLast.", SpeechText.fromMarkdown(md))
    }

    @Test
    fun headingsAndListItemsEndInAStop() {
        val md = "# Plan\n\n- one\n- two!\n\n1. third"
        assertEquals(listOf("Plan.", "one.", "two!", "third."), SpeechText.sentences(SpeechText.fromMarkdown(md), "en"))
    }

    @Test
    fun readsATableRowByRow() {
        val md = "| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |"
        assertEquals("1, 2.\n3, 4.", SpeechText.fromMarkdown(md))
    }

    @Test
    fun dropsCitationMarksAndKeepsImageDescriptions() {
        assertEquals("The sea is deep.", SpeechText.fromMarkdown("The sea is deep [1][S2]."))
        assertEquals("A red boat.", SpeechText.fromMarkdown("![A red boat](https://example.org/b.png)"))
    }

    @Test
    fun splitsSentencesByTheLanguageRules() {
        val sentences = SpeechText.sentences("Er kam um 3.5 Uhr. Er blieb lange! Wirklich?", "de")
        assertEquals(3, sentences.size, sentences.toString())
        assertTrue(sentences.last().endsWith("Wirklich?"))
        assertEquals(listOf("一つ目です。", "二つ目です。"), SpeechText.sentences("一つ目です。二つ目です。", "ja"))
    }

    @Test
    fun blankTextHasNoSentences() {
        assertEquals(emptyList(), SpeechText.sentences("  \n \n"))
    }
}
