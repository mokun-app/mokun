package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class AnswerTrackerTest {
    private fun snap(generating: Boolean, stream: String? = null, vararg rows: Pair<String, String>, ask: Boolean = false) =
        AnswerSnapshot(generating, stream, rows.map { AnswerMessage(it.first, it.second) }, ask)

    private val idle = snap(false, null, "u1" to "old answer.")

    @Test
    fun speaksACompleteSentenceOnceTheNextOneBegins() {
        val t = AnswerTracker(idle, "en")
        assertEquals(emptyList(), t.observe(snap(true, "Hello there", "u1" to "old answer.")).sentences)
        assertEquals(listOf("Hello there."), t.observe(snap(true, "Hello there. And", "u1" to "old answer.")).sentences)
        assertEquals(emptyList(), t.observe(snap(true, "Hello there. And so", "u1" to "old answer.")).sentences)
    }

    @Test
    fun theCommittedRowSpeaksOnlyWhatTheStreamDidNotCover() {
        val t = AnswerTracker(idle, "en")
        t.observe(snap(true, "One. Two. Thr"))
        val done = t.observe(snap(false, null, "a2" to "One. Two. Three."))
        assertEquals(listOf("Three."), done.sentences)
        assertTrue(done.finished)
    }

    @Test
    fun aRowCommittedWhileTheStreamStillShowsItIsSpokenOnceFromTheRow() {
        val t = AnswerTracker(idle, "en")
        val update = t.observe(snap(false, "Same text.", "a2" to "Same text."))
        assertEquals(listOf("Same text."), update.sentences)
        assertTrue(update.finished)
    }

    @Test
    fun aRunThatWasAlreadyGoingIsNotThisAnswer() {
        val t = AnswerTracker(snap(true, "Earlier words. More", "u1" to "q"), "en")
        assertEquals(emptyList(), t.observe(snap(true, "Earlier words. More. Again", "u1" to "q", "a0" to "Earlier words.")).sentences)
        assertFalse(t.observe(snap(false, null, "u1" to "q", "a0" to "Earlier words. More.")).finished)
        val mine = t.observe(snap(true, "Mine. Next", "u1" to "q", "a0" to "Earlier words. More."))
        assertEquals(listOf("Mine."), mine.sentences)
        assertTrue(t.observe(snap(false, null, "a1" to "Mine. Next.")).finished)
    }

    @Test
    fun finishesOnlyAfterTheRunWasSeen() {
        val t = AnswerTracker(idle, "en")
        assertFalse(t.observe(idle).finished)
        t.observe(snap(true, "x"))
        assertTrue(t.observe(snap(false)).finished)
        assertEquals(AnswerUpdate(), t.observe(snap(true, "More. Text")))
    }

    @Test
    fun codeInTheAnswerIsNotSpoken() {
        val t = AnswerTracker(idle, "en")
        val update = t.observe(snap(false, null, "a1" to "Run this.\n\n```sh\nls\n```\n\nThen wait."))
        assertEquals(listOf("Run this.", "Then wait."), update.sentences)
    }
}
