package app.mokun.companion.offline

import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.SearchOutcome
import app.mokun.companion.chats.SearchScope
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

class KeptCopySeamTest {
    private val dir: File = createTempDirectory("kept-seam").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private val copy = OfflineCopies(dir, Dispatchers.IO).forHost("h")

    private fun reply(vararg ids: String) = HostReply.Ok(
        Json.parseToJsonElement("""{"sessions":[${ids.joinToString(",") { """{"id":"$it","title":"Chat $it","updatedAt":1000}""" }}]}""") as JsonObject,
    )

    @Test
    fun `a cold start without the computer shows the kept list, then the live list replaces it`() = runBlocking {
        copy.saveSessions(listOf(SessionSummary("old1", title = "Old one"), SessionSummary("old2", title = "Old two")))
        val answers = mutableMapOf<String, HostReply>()
        val repo = ChatListRepository({ method, _ -> answers[method] ?: HostReply.Failed }, copy)
        assertTrue(repo.sessions.value.isEmpty())
        repo.loadKept()
        assertEquals(listOf("old1", "old2"), repo.sessions.value.map { it.id })
        repo.refresh()
        assertTrue(repo.lastRefreshFailed.value)
        assertEquals(listOf("old1", "old2"), repo.sessions.value.map { it.id })
        answers["listSessions"] = reply("new1")
        repo.refresh()
        assertFalse(repo.lastRefreshFailed.value)
        assertEquals(listOf("new1"), repo.sessions.value.map { it.id })
        assertEquals(listOf("new1"), copy.sessions()!!.map { it.id })
    }

    @Test
    fun `a search without the computer looks in the kept copy`() = runBlocking {
        copy.saveSessions(listOf(SessionSummary("a", title = "Trip to Porto"), SessionSummary("b", title = "Taxes")))
        val repo = ChatListRepository(HostCaller.None, copy)
        val outcome = repo.search("porto", SearchScope.All)
        assertEquals(listOf("a"), assertIs<SearchOutcome.FromCopy>(outcome).chats.map { it.id })
    }

    @Test
    fun `without any copy a search says it is unavailable`() = runBlocking {
        assertIs<SearchOutcome.Unavailable>(ChatListRepository(HostCaller.None, copy).search("x", SearchScope.All))
    }
}
