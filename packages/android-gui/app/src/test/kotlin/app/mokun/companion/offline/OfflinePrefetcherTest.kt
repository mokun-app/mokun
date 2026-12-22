package app.mokun.companion.offline

import app.mokun.client.wire.SessionSummary
import app.mokun.client.wire.Wire
import app.mokun.kit.offline.OfflinePrefetch
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject

private class ScriptedReader(
    val chats: Map<String, String>,
    val turns: Map<String, String> = emptyMap(),
    val texts: Map<String, String> = emptyMap(),
) : ChatReader {
    val peeked = mutableListOf<String>()
    val fetched = mutableListOf<String>()

    override suspend fun peek(sessionId: String): JsonObject? {
        peeked += sessionId
        return chats[sessionId]?.let { Wire.json.parseToJsonElement(it) as JsonObject }
    }

    override suspend fun turn(sessionId: String, turnId: String): JsonObject? {
        fetched += "turn:$turnId"
        return turns[turnId]?.let { Wire.json.parseToJsonElement(it) as JsonObject }
    }

    override suspend fun fullText(sessionId: String, messageId: String): String? {
        fetched += "text:$messageId"
        return texts[messageId]
    }
}

class OfflinePrefetcherTest {
    private val dir: File = createTempDirectory("prefetch").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private val copy = OfflineCopies(dir, Dispatchers.IO).forHost("h")
    private val free = OfflinePrefetch.Conditions(inWindow = true, connected = true, metered = false, dataSaver = false)

    private fun chat(id: String, updated: Double) = SessionSummary(id = id, updatedAt = updated, messageCount = 2)

    private val messages = """{"messages":[{"id":"m1","role":"user","text":"hi"},
        {"id":"m2","role":"assistant","text":"long","textDeferred":true,"turnPresentation":{"turnId":"t1","bodiesDeferred":true}}]}"""
    private val turn = """{"turnPresentation":{"turnId":"t1","steps":[{"id":"s","phase":"completed"}]}}"""
    private val runningTurn = """{"turnPresentation":{"turnId":"t1","steps":[{"id":"s","phase":"running"}]}}"""

    @Test
    fun `new chats are fetched with their step data and long texts, the open one is skipped`() = runBlocking {
        val reader = ScriptedReader(mapOf("a" to messages, "b" to messages, "open" to messages), mapOf("t1" to turn), mapOf("m2" to "the whole text"))
        val written = OfflinePrefetcher(reader, copy, { free }, { "open" }).run(listOf(chat("a", 3.0), chat("b", 2.0), chat("open", 9.0)))
        assertEquals(2, written)
        assertTrue("open" !in reader.peeked)
        assertEquals(2, copy.transcript("a")!!.messages.size)
        assertEquals("the whole text", copy.fullText("a", "m2"))
        assertTrue(copy.turn("a", "t1") != null)
    }

    @Test
    fun `a chat whose copy is newer than its last change is not fetched again`() = runBlocking {
        copy.saveTranscript(KeptTranscript("a", (Wire.json.parseToJsonElement(messages) as JsonObject)["messages"] as kotlinx.serialization.json.JsonArray, null, savedAt = 5_000))
        val reader = ScriptedReader(mapOf("a" to messages, "b" to messages))
        OfflinePrefetcher(reader, copy, { free }, { null }).run(listOf(chat("a", 4_000.0), chat("b", 4_000.0)))
        assertEquals(listOf("b"), reader.peeked)
    }

    @Test
    fun `a turn that is still running is not frozen into the copy`() = runBlocking {
        val reader = ScriptedReader(mapOf("a" to messages), mapOf("t1" to runningTurn))
        OfflinePrefetcher(reader, copy, { free }, { null }).run(listOf(chat("a", 1.0)))
        assertNull(copy.turn("a", "t1"))
    }

    @Test
    fun `it stops the moment the network is metered or the app left the screen`() = runBlocking {
        val reader = ScriptedReader(mapOf("a" to messages, "b" to messages))
        var calls = 0
        val conditions = { if (calls++ == 0) free else free.copy(metered = true) }
        val written = OfflinePrefetcher(reader, copy, conditions, { null }).run(listOf(chat("a", 2.0), chat("b", 1.0)))
        assertEquals(1, written)
        assertEquals(listOf("a"), reader.peeked)
        assertEquals(0, OfflinePrefetcher(ScriptedReader(mapOf("c" to messages)), copy, { free.copy(inWindow = false) }, { null }).run(listOf(chat("c", 1.0))))
    }

    @Test
    fun `a chat the computer does not answer for is left alone`() = runBlocking {
        val written = OfflinePrefetcher(ScriptedReader(emptyMap()), copy, { free }, { null }).run(listOf(chat("a", 1.0)))
        assertEquals(0, written)
        assertNull(copy.transcript("a"))
    }
}
