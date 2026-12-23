package app.mokun.companion.chat.transcript

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers

class TranscriptModelTest {
    private val chat = TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", "Sure.")))

    private fun rows(chatId: String?) = TranscriptModel(chat.store, chat.data, chatId, CoroutineScope(Dispatchers.Unconfined)).ui.value.rows.size

    @Test
    fun `draws only the state of the chat on screen`() {
        assertEquals(2, rows("s1"))
        assertEquals(0, rows("s2"))
        assertEquals(0, rows(null))
    }

    @Test
    fun `what was on screen stays, settled, when the computer's focus moves to another chat`() {
        val shown = TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", "Sure.")), generating = true)
        val model = TranscriptModel(shown.store, shown.data, "s1", CoroutineScope(Dispatchers.Unconfined))
        val before = model.ui.value.rows.size
        shown.store.adoptFrame(buildJsonObject { put("sessionId", "s2") }, 3)
        assertEquals("s1", model.ui.value.sessionId)
        assertFalse(model.ui.value.answering)
        assertTrue(model.ui.value.rows.size in 2..before)
    }
}
