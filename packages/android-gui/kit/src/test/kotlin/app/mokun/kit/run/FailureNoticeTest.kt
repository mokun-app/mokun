package app.mokun.kit.run

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

class FailureNoticeTest {
    private data class Message(val role: String, val kind: String? = null, val title: String? = null)

    private fun row(m: Message) = FailureNoticeRow.of(m.kind, null, m.title, null, null)

    private fun ofTurn(vararg messages: Message) = FailureNoticeRow.ofTurn(messages.toList(), { it.role == "user" }, ::row)?.title

    @Test
    fun theNewestFailureRowOfTheLastTurnCounts() {
        val old = Message("system", "run_failed", "Old failure")
        assertEquals("Second", ofTurn(Message("user"), Message("system", "start_failed", "First"), Message("system", "compaction_failed", "Second"), Message("assistant")))
        assertNull(ofTurn(old, Message("user"), Message("system", "context_compacted", "Compacted")))
        assertEquals("Old failure", ofTurn(old))
        assertNull(ofTurn())
    }

    @Test
    fun aFailureReadsItsRowsTitleSummaryAndIconAsTheyAre() {
        val row = FailureNoticeRow("raw", "Model not loaded", "Load it and try again.", "unloaded")
        assertEquals(
            GenerationNotice(GenerationNotice.Kind.FAILED, "Model not loaded", "Load it and try again.", "unloaded"),
            GenerationNotice.live("failed", "Something: else entirely", false, row),
        )
    }

    @Test
    fun aFailureWithoutSuchARowIsShownUnsplit() {
        val notice = "Server error: the answer was cut off"
        assertEquals(GenerationNotice(GenerationNotice.Kind.FAILED, notice, null), GenerationNotice.live("failed", " $notice ", false, null))
        val untitled = FailureNoticeRow("Row words: kept whole", null, null, null)
        assertEquals("Row words: kept whole", GenerationNotice.live("failed", notice, false, untitled)?.title)
        assertNull(GenerationNotice.live("failed", null, false, null)?.title)
    }

    @Test
    fun aStoppedRunStillReadsItsNotice() {
        val row = FailureNoticeRow(null, "Response failed", null, null)
        val got = GenerationNotice.live("stopped", "Stopped early: the step limit was reached", false, row)
        assertEquals("Stopped early", got?.title)
        assertEquals("the step limit was reached", got?.detail)
        assertNull(GenerationNotice.live("failed", "x", true, row))
    }
}
