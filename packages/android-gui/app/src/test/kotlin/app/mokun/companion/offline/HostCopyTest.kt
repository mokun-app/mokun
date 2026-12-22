package app.mokun.companion.offline

import app.mokun.client.wire.SessionSummary
import app.mokun.client.wire.Wire
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

private val CHAT_ROWS = """
    [{"id":"m1","role":"user","text":"Plan a trip to Lisbon in May"},
     {"id":"m2","role":"assistant","text":"Here is a plan.","toolCalls":[{"id":"c1","name":"search"}],
      "turnPresentation":{"turnId":"t1","steps":[{"id":"s1","phase":"completed","title":"Searched"}],"bodiesDeferred":true},"textDeferred":true}]
""".trimIndent()

class HostCopyTest {
    private val dir: File = createTempDirectory("host-copy").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private val copies = OfflineCopies(dir, Dispatchers.IO)
    private val copy = copies.forHost("host-a")

    private fun rows(json: String = CHAT_ROWS) = Wire.json.parseToJsonElement(json) as JsonArray

    private fun chat(id: String, title: String? = "Chat $id", updated: Double = 1000.0, design: Boolean? = null) =
        SessionSummary(id = id, title = title, updatedAt = updated, projectDesign = design, preview = "Answer $id")

    @Test
    fun `the chat list comes back as it was written, without design chats`() = runBlocking {
        assertFalse(copy.holds())
        assertNull(copy.sessions())
        copy.saveSessions(listOf(chat("a"), chat("b"), chat("d", design = true)))
        assertTrue(copy.holds())
        assertEquals(listOf("a", "b"), copy.sessions()!!.map { it.id })
        assertEquals("Chat a", copy.sessions()!![0].title)
    }

    @Test
    fun `a damaged list reads as absent and is deleted`() = runBlocking {
        copy.saveSessions(listOf(chat("a")))
        File(dir, "host-a/sessions.json").writeText("[{\"id\":")
        assertNull(copy.sessions())
        assertFalse(copy.holds())
    }

    @Test
    fun `an opened chat is kept as the computer sent it and decodes like the live stream`() = runBlocking {
        copy.saveTranscript(KeptTranscript("chat/1", rows(), null))
        val kept = assertNotNull(copy.transcript("chat/1"))
        val state = kept.asState()
        assertEquals(listOf("m1", "m2"), state.messages!!.map { it.id })
        assertEquals("chat/1", state.sessionId)
        assertEquals("t1", state.messages!![1].turnPresentation?.turnId)
        assertEquals(listOf("c1"), state.messages!![1].toolCalls.map { it.id })
        assertNull(copy.transcript("other"))
    }

    @Test
    fun `a damaged or foreign transcript reads as absent`() = runBlocking {
        copy.saveTranscript(KeptTranscript("a", rows(), null))
        val file = File(dir, "host-a/messages/a.json")
        file.writeText(file.readText().take(40))
        assertNull(copy.transcript("a"))
        assertFalse(file.exists())
        copy.saveTranscript(KeptTranscript("b", rows(), null))
        File(dir, "host-a/messages/b.json").copyTo(File(dir, "host-a/messages/c.json"))
        assertNull(copy.transcript("c"))
    }

    @Test
    fun `the age is the write time and reading does not freshen it`() = runBlocking {
        copy.saveTranscript(KeptTranscript("a", rows(), null, savedAt = 1_234_567L))
        File(dir, "host-a/messages/a.json").setLastModified(5)
        assertEquals(1_234_567L, copy.transcriptAge("a"))
        copy.transcript("a")
        assertEquals(1_234_567L, copy.transcriptAge("a"))
        assertNull(copy.transcriptAge("nope"))
        assertEquals(mapOf("a" to 1_234_567L), copy.writtenAges(listOf("a", "nope")))
    }

    @Test
    fun `search finds a chat by its title, its project or its kept text`() = runBlocking {
        copy.saveSessions(listOf(chat("a", title = "Trip planning", updated = 3.0), chat("b", title = "Taxes", updated = 2.0), chat("c", title = "Éclair recipe", updated = 1.0)))
        copy.saveTranscript(KeptTranscript("b", rows(), null))
        assertEquals(listOf("a"), copy.search("trip PLAN").map { it.id })
        assertEquals(listOf("b"), copy.search("Lisbon").map { it.id })
        assertEquals(listOf("c"), copy.search("eclair").map { it.id })
        assertEquals(emptyList(), copy.search("zzz"))
        assertEquals(emptyList(), copy.search("   "))
    }

    @Test
    fun `search does not make every chat recent`() = runBlocking {
        copy.saveSessions(listOf(chat("b")))
        copy.saveTranscript(KeptTranscript("b", rows(), null))
        val file = File(dir, "host-a/messages/b.json")
        file.setLastModified(7_000)
        copy.search("Lisbon")
        assertEquals(7_000, file.lastModified())
    }

    @Test
    fun `long texts, step data and pictures are kept per chat`() = runBlocking {
        copy.saveFullText("a", "m2", "the whole answer")
        assertEquals("the whole answer", copy.fullText("a", "m2"))
        assertNull(copy.fullText("a", "m9"))
        copy.saveTurn("a", "t1", Wire.json.parseToJsonElement("""{"turnPresentation":{"turnId":"t1"}}""") as JsonObject)
        assertEquals("t1", ((copy.turn("a", "t1")!!["turnPresentation"]) as JsonObject)["turnId"]?.toString()?.trim('"'))
        copy.saveImage("img/1", byteArrayOf(1, 2, 3))
        assertEquals(listOf<Byte>(1, 2, 3), copy.image("img/1")!!.toList())
        copy.forgetChat("a")
        assertNull(copy.fullText("a", "m2"))
        assertNull(copy.turn("a", "t1"))
    }

    @Test
    fun `saving the list marks the sync time`() = runBlocking {
        assertNull(copy.lastSync())
        copy.saveSessions(listOf(chat("a")))
        assertTrue(copy.lastSync()!! > 0)
        copy.markSynced(42)
        assertEquals(42, copy.lastSync())
    }

    @Test
    fun `two computers never mix and removing one deletes only its own files`() = runBlocking {
        val other = copies.forHost("host-b")
        copy.saveSessions(listOf(chat("a")))
        other.saveSessions(listOf(chat("z")))
        copies.purge("host-a")
        assertFalse(File(dir, "host-a").exists())
        assertEquals(listOf("z"), copies.forHost("host-b").sessions()!!.map { it.id })
        assertNull(copies.forHost("host-a").sessions())
    }
}
