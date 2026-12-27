package app.mokun.companion.chats

import app.mokun.client.wire.RunOrigin
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Plays a computer: answers by method name and remembers every call. */
private class ScriptedHost(private val answers: MutableMap<String, HostReply>) : HostCaller {
    val calls = mutableListOf<Pair<String, JsonObject>>()

    override suspend fun call(method: String, params: JsonObject): HostReply {
        calls += method to params
        return answers[method] ?: HostReply.Failed
    }
}

private fun sessionsReply(vararg ids: String) = HostReply.Ok(
    Json.parseToJsonElement("""{"sessions":[${ids.joinToString(",") { """{"id":"$it","title":"Chat $it","updatedAt":1000}""" }}]}""") as JsonObject,
)

class ChatListRepositoryTest {
    @Test
    fun `a refresh lists the computer's chats and keeps them as the phone's copy`() = runTest {
        val kept = mutableListOf<SessionSummary>()
        val copy = object : KeptCopy by KeptCopy.None {
            override suspend fun saveSessions(sessions: List<SessionSummary>) {
                kept += sessions
            }
        }
        val host = ScriptedHost(mutableMapOf("listSessions" to sessionsReply("a", "b")))
        val repo = ChatListRepository(host, copy)
        repo.refresh()
        assertEquals(listOf("a", "b"), repo.sessions.value.map { it.id })
        assertEquals(listOf("a", "b"), kept.map { it.id })
        assertEquals(false, repo.lastRefreshFailed.value)
    }

    @Test
    fun `a chat that was listed and is no longer is reported gone, until it is listed again`() = runTest {
        val answers = mutableMapOf<String, HostReply>("listSessions" to sessionsReply("a", "b"))
        val repo = ChatListRepository(ScriptedHost(answers))
        repo.refresh()
        assertTrue(repo.presence.value.gone.isEmpty())
        answers["listSessions"] = sessionsReply("b")
        repo.refresh()
        assertEquals(setOf("a"), repo.presence.value.gone)
        answers.remove("listSessions")
        repo.refresh()
        assertEquals(setOf("a"), repo.presence.value.gone)
        answers["listSessions"] = sessionsReply("a", "b")
        repo.refresh()
        assertEquals(ChatPresence(listed = setOf("a", "b")), repo.presence.value)
    }

    /** A phone's copy holding [ids], recording which chats it is told to forget. */
    private class HeldCopy(private val ids: List<String>) : KeptCopy by KeptCopy.None {
        val forgotten = mutableListOf<String>()

        override suspend fun sessions() = ids.map { SessionSummary(id = it) }

        override suspend fun forgetChat(sessionId: String) {
            forgotten += sessionId
        }
    }

    @Test
    fun `with unlisted ids a chat is gone only when it is in neither list`() = runTest {
        val answers = mutableMapOf<String, HostReply>("listSessions" to sessionsReply("a", "b", "c"))
        val repo = ChatListRepository(ScriptedHost(answers))
        repo.refresh()
        answers["listSessions"] = HostReply.Ok(
            Json.parseToJsonElement("""{"sessions":[{"id":"a","title":"Chat a","updatedAt":1000}],"unlisted":["b"]}""") as JsonObject,
        )
        repo.refresh()
        assertEquals(setOf("c"), repo.presence.value.gone)
    }

    @Test
    fun `a chat of the kept list that the computer no longer lists is forgotten, also before the copy was read`() = runTest {
        val copy = HeldCopy(listOf("a", "b"))
        ChatListRepository(ScriptedHost(mutableMapOf("listSessions" to sessionsReply("b"))), copy).refresh()
        assertEquals(listOf("a"), copy.forgotten)
    }

    @Test
    fun `an empty chat or an agent's run chat leaving the list is not gone, a code run chat is`() = runTest {
        val run = RunOrigin(agent = "digest", trigger = "schedule")
        val copy = object : KeptCopy by KeptCopy.None {
            val forgotten = mutableListOf<String>()

            override suspend fun sessions() = listOf(
                SessionSummary(id = "empty", messageCount = 0),
                SessionSummary(id = "run", messageCount = 3, origin = run),
                SessionSummary(id = "code-run", messageCount = 3, kind = SessionSummary.CODE_KIND, origin = run),
                SessionSummary(id = "plain", messageCount = 2),
            )

            override suspend fun forgetChat(sessionId: String) {
                forgotten += sessionId
            }
        }
        val repo = ChatListRepository(ScriptedHost(mutableMapOf("listSessions" to sessionsReply("other"))), copy)
        repo.refresh()
        assertEquals(listOf("code-run", "plain"), copy.forgotten.sorted())
        assertEquals(setOf("code-run", "plain"), repo.presence.value.gone)
    }

    @Test
    fun `a chat whose folder is away stays listed, keeps its copy and is not gone`() = runTest {
        val copy = HeldCopy(listOf("away"))
        val answers = mutableMapOf<String, HostReply>(
            "listSessions" to HostReply.Ok(Json.parseToJsonElement("""{"sessions":[{"id":"away","kind":"code","unavailable":true}]}""") as JsonObject),
        )
        val repo = ChatListRepository(ScriptedHost(answers), copy)
        repo.refresh()
        assertEquals(ChatPresence(listed = setOf("away"), unavailable = setOf("away")), repo.presence.value)
        assertTrue(copy.forgotten.isEmpty())
        answers["listSessions"] = sessionsReply("away")
        repo.refresh()
        assertEquals(ChatPresence(listed = setOf("away")), repo.presence.value)
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun `the list is read again while the open chat is marked, and no longer once it is not`() = runTest {
        val away = HostReply.Ok(Json.parseToJsonElement("""{"sessions":[{"id":"away","kind":"code","unavailable":true}]}""") as JsonObject)
        val answers = mutableMapOf<String, HostReply>("listSessions" to away)
        val host = ScriptedHost(answers)
        val repo = ChatListRepository(host)
        repo.refresh()
        fun reads() = host.calls.count { it.first == "listSessions" }
        val rereading = launch { repo.rereadWhileAway("away", firstPauseMs = 10, lastPauseMs = 40) }
        runCurrent()
        assertEquals(2, reads(), "once at once")
        advanceTimeBy(31)
        assertEquals(4, reads(), "after 10 and another 20")
        answers["listSessions"] = sessionsReply("away")
        advanceTimeBy(40)
        assertEquals(5, reads())
        advanceTimeBy(500)
        assertEquals(5, reads())
        rereading.cancel()
    }

    @Test
    fun `without a marked chat nothing is read`() = runTest {
        val host = ScriptedHost(mutableMapOf("listSessions" to sessionsReply("a")))
        val repo = ChatListRepository(host)
        repo.refresh()
        repo.rereadIfAway()
        assertEquals(1, host.calls.count { it.first == "listSessions" })
    }

    @Test
    fun `nothing is forgotten without an answer, or from a list with a row that names no chat`() = runTest {
        val copy = HeldCopy(listOf("a", "b"))
        val answers = mutableMapOf<String, HostReply>()
        val repo = ChatListRepository(ScriptedHost(answers), copy)
        repo.loadKept()
        repo.refresh()
        answers["listSessions"] = HostReply.Ok(Json.parseToJsonElement("""{"sessions":[{"id":"b"},{"title":"cut"}]}""") as JsonObject)
        repo.refresh()
        assertTrue(copy.forgotten.isEmpty())
        assertTrue(repo.presence.value.gone.isEmpty())
    }

    @Test
    fun `an unanswered refresh keeps what was shown and says so`() = runTest {
        val answers = mutableMapOf<String, HostReply>("listSessions" to sessionsReply("a"))
        val repo = ChatListRepository(ScriptedHost(answers))
        repo.refresh()
        answers.remove("listSessions")
        repo.refresh()
        assertEquals(listOf("a"), repo.sessions.value.map { it.id })
        assertTrue(repo.lastRefreshFailed.value)
    }

    @Test
    fun `an action goes to the computer with the chat's id and is followed by a refresh`() = runTest {
        val host = ScriptedHost(mutableMapOf("listSessions" to sessionsReply("a"), "setSessionArchived" to HostReply.Ok(null)))
        val repo = ChatListRepository(host)
        assertTrue(repo.setArchived("a", true))
        val (method, params) = host.calls.first()
        assertEquals("setSessionArchived", method)
        assertEquals("a", params["id"]?.jsonPrimitive?.content)
        assertEquals("true", params["archived"]?.jsonPrimitive?.content)
        assertTrue(host.calls.drop(1).any { it.first == "listSessions" })
    }

    @Test
    fun `a refused action is reported and the list is read again anyway`() = runTest {
        val host = ScriptedHost(mutableMapOf("listSessions" to sessionsReply("a")))
        assertEquals(false, ChatListRepository(host).delete("a"))
        assertTrue(host.calls.drop(1).any { it.first == "listSessions" })
    }

    @Test
    fun `search falls back to the kept copy only when one exists`() = runTest {
        val none = ChatListRepository(ScriptedHost(mutableMapOf()))
        assertIs<SearchOutcome.Unavailable>(none.search("plan", SearchScope.All))
        val held = object : KeptCopy by KeptCopy.None {
            override suspend fun holds() = true

            override suspend fun search(query: String) = listOf(SessionSummary(id = "k", title = "Plan"), SessionSummary(id = "z", title = "Plan", archivedAt = 1.0))
        }
        val fromCopy = ChatListRepository(ScriptedHost(mutableMapOf()), held)
        assertEquals(listOf("k", "z"), (fromCopy.search("plan", SearchScope.All) as SearchOutcome.FromCopy).chats.map { it.id })
        assertEquals(listOf("z"), (fromCopy.search("plan", SearchScope.Archived) as SearchOutcome.FromCopy).chats.map { it.id })
    }

    @Test
    fun `the code catalog reads an answer and treats anything else as no code`() {
        val reply = buildJsonObject {
            put("enabled", true)
            put("projects", Json.parseToJsonElement("""[{"projectId":"r1","name":"repo","live":true},{"name":"no id"}]"""))
        }
        val parsed = CodeProjectsReply.of(reply)
        assertEquals(listOf(CodeProject("r1", "repo", true)), parsed.projects)
        assertTrue(parsed.showsInDrawer)
        assertEquals(false, CodeProjectsReply.of(null).showsInDrawer)
    }
}
