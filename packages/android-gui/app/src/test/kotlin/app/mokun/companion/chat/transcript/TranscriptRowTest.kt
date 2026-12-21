package app.mokun.companion.chat.transcript

import app.mokun.client.wire.ChatMessage
import org.junit.Assert.assertEquals
import org.junit.Test

class TranscriptRowTest {
    private fun msg(id: String, role: String, text: String = "x") = ChatMessage(id = id, role = role, text = text)

    @Test
    fun `the live answer and the finished one share a key`() {
        val rows = listOf(msg("u1", "user"), msg("a1", "assistant"))
        val live = TranscriptRow.items(listOf(msg("u1", "user")), answering = true).last().key
        val done = TranscriptRow.items(rows, answering = false).last().key
        assertEquals("answer:u1", live)
        assertEquals(live, done)
    }

    @Test
    fun `earlier rows keep their own ids`() {
        val rows = listOf(msg("u1", "user"), msg("a1", "assistant"), msg("u2", "user"), msg("a2", "assistant"))
        assertEquals(listOf("u1", "a1", "u2", "answer:u2"), TranscriptRow.items(rows, false).map { it.key })
    }

    @Test
    fun `a hollow assistant row is not a transcript row`() {
        assertEquals(false, TranscriptMessages.isTranscriptRow(msg("a", "assistant", "")))
        assertEquals(true, TranscriptMessages.isTranscriptRow(msg("a", "assistant", "hi")))
        assertEquals(false, TranscriptMessages.isTranscriptRow(msg("t", "tool", "out")))
    }
}
