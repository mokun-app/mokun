package app.mokun.companion.chat.transcript

import kotlin.test.Test
import kotlin.test.assertEquals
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
}
