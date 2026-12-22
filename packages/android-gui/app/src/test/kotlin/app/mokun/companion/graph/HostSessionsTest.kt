package app.mokun.companion.graph

import app.mokun.client.connection.ConnectionConfig
import app.mokun.companion.support.TestContracts
import app.mokun.companion.support.TestHosts
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.JsonObject

class HostSessionsTest {
    private class Fake(val id: String) {
        var closed = 0
    }

    private val ended = ArrayList<Fake>()
    private val sessions = HostSessions<Fake> { ended += it.also { fake -> fake.closed++ } }

    @Test
    fun `a session is made once and handed out again`() = runBlocking {
        val first = sessions.on("a") { Fake("a") }
        assertSame(first, sessions.on("a") { error("made twice") })
    }

    @Test
    fun `opening another computer ends the old one exactly once`() = runBlocking {
        val old = sessions.on("a") { Fake("a") }!!
        sessions.on("b") { Fake("b") }
        assertEquals(1, old.closed)
        assertFalse(sessions.has("a"))
        assertTrue(sessions.has("b"))
        assertFalse(sessions.release("a"))
        assertEquals(1, old.closed)
    }

    @Test
    fun `releasing twice ends once, and a new session can follow`() = runBlocking {
        val old = sessions.on("a") { Fake("a") }!!
        assertTrue(sessions.release("a"))
        assertFalse(sessions.release("a"))
        assertEquals(1, old.closed)
        val again = sessions.on("a") { Fake("a") }
        assertNotNull(again)
        assertEquals(0, again.closed)
    }

    @Test
    fun `a session that could not be made is not kept and the others stay ended`() = runBlocking {
        assertNull(sessions.on("a") { null })
        assertFalse(sessions.has("a"))
    }

    @Test
    fun `a page still showing the closed session neither crashes nor opens connections again`() = runBlocking {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val assets = TestContracts.assets
        val real = HostSessions<HostSession> { it.close() }
        val session = real.on("h1") {
            HostSession(TestHosts.saved, null, { after -> ConnectionConfig(lanes = assets.lanes, appProtocolVersion = assets.protocolVersion, after = after) }, scope)
        }!!
        val surface = session.codeSurface("repo")
        assertTrue(real.release("h1"))
        assertFalse(real.release("h1"))
        session.close()

        session.chats.refresh()
        surface.actions.call("listSessions", JsonObject(emptyMap()))
        session.codeSurface("other").start()
        session.connection.start()
    }
}
