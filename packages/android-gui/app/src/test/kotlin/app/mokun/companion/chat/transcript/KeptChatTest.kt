package app.mokun.companion.chat.transcript

import app.mokun.client.wire.CompanionState
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import app.mokun.client.state.StateStore

class KeptChatTest {
    @Test
    fun `the phone's copy stands in for the chat until the computer sends it, and never for another chat`() = runBlocking {
        val chat = TestChat(emptyList())
        val asked = mutableListOf<String>()
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val empty = StateStore(scope)
        val held = TranscriptModel(empty, chat.data, "s1", scope, kept = { asked += it; CompanionState(sessionId = it) })
        assertEquals(listOf("s1"), asked)
        assertEquals("s1", held.ui.value.sessionId)
        val wrong = TranscriptModel(empty, chat.data, "s1", scope, kept = { CompanionState(sessionId = "s2") })
        assertEquals(null, wrong.ui.value.sessionId)
    }
}
