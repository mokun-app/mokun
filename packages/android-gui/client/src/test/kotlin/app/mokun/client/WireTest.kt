package app.mokun.client

import app.mokun.client.connection.ProtocolOutcome
import app.mokun.client.connection.ProtocolRule
import app.mokun.client.socket.SocketFrame
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.SessionReplies
import app.mokun.client.wire.Wire
import app.mokun.kit.stream.StatePatchStamp
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive

class WireTest {
    private fun fixture(name: String): JsonObject = Wire.json.parseToJsonElement(File(Contracts.fixtures, name).readText()).jsonObject

    @Test
    fun `the state fixture decodes into the typed picture`() {
        val state = CompanionState.of(fixture("state.json"))
        assertNotNull(state.sessionId)
        assertEquals(false, state.generating)
        assertEquals("idle", state.generationPhase)
        assertTrue(state.availableModels.isNotEmpty())
    }

    @Test
    fun `the session list fixture decodes every row`() {
        val result = fixture("listSessions.json")["result"] as JsonObject
        val sessions = assertNotNull(SessionReplies.sessions(result))
        assertEquals(result["sessions"]!!.jsonArray.size, sessions.size)
        assertTrue(sessions.all { it.id.isNotEmpty() })
    }

    @Test
    fun `a row says whether its chat cannot run now, and one without the field can`() {
        val rows = listOf(
            JsonObject(mapOf("id" to JsonPrimitive("away"), "unavailable" to JsonPrimitive(true))),
            JsonObject(mapOf("id" to JsonPrimitive("here"))),
        )
        val sessions = assertNotNull(SessionReplies.sessions(JsonObject(mapOf("sessions" to JsonArray(rows)))))
        assertEquals(listOf(true, false), sessions.map { it.unavailable })
    }

    @Test
    fun `the peeked transcript fixture decodes every message`() {
        val result = fixture("peekSession.json")["result"] as JsonObject
        val messages = SessionReplies.peeked(result)
        assertEquals(result["messages"]!!.jsonArray.size, messages.size)
        assertEquals("user", messages.first().role)
    }

    @Test
    fun `unknown fields and kinds are tolerated`() {
        val raw = fixture("state.json").toMutableMap().apply {
            put("aFieldFromTheFuture", JsonPrimitive(1))
            put("approvalMode", JsonPrimitive("a-mode-from-the-future"))
            put("generationPhase", JsonPrimitive("a-phase-from-the-future"))
        }
        val state = CompanionState.of(JsonObject(raw))
        assertEquals("a-phase-from-the-future", state.generationPhase)
    }

    @Test
    fun `a broken row drops itself and never the whole picture`() {
        val result = JsonObject(
            mapOf(
                "sessions" to JsonArray(
                    listOf(
                        JsonObject(mapOf("id" to JsonPrimitive("a"), "title" to JsonPrimitive("kept"))),
                        JsonObject(mapOf("title" to JsonPrimitive("no id: dropped"))),
                        JsonPrimitive("not even an object"),
                        JsonObject(mapOf("id" to JsonPrimitive("b"), "updatedAt" to JsonPrimitive("not a number"))),
                    ),
                ),
            ),
        )
        val ids = assertNotNull(SessionReplies.sessions(result)).map { it.id }
        assertTrue("a" in ids)
        assertTrue(ids.none { it.isEmpty() })
    }

    @Test
    fun `one field that does not decode costs that field and not the state`() {
        val raw = JsonObject(
            mapOf(
                "sessionId" to JsonPrimitive("s1"),
                "generating" to JsonPrimitive(true),
                "todos" to JsonPrimitive("not a list"),
                "contextTokens" to JsonPrimitive("many"),
            ),
        )
        val state = CompanionState.of(raw)
        assertEquals("s1", state.sessionId)
        assertEquals(true, state.generating)
    }

    @Test
    fun `every protocol version case of the contract`() {
        val cases = Wire.json.parseToJsonElement(Contracts.text("companion-protocol-version.json")).jsonObject["cases"]!!.jsonArray
        cases.forEach { case ->
            val c = case.jsonObject
            val expected = when (c["outcome"]!!.jsonPrimitive.content) {
                "connect" -> ProtocolOutcome.Connect
                "updateApp" -> ProtocolOutcome.UpdateApp
                else -> ProtocolOutcome.UpdateHost
            }
            assertEquals(expected, ProtocolRule.judge(c["app"]!!.jsonPrimitive.int(), c["host"]), c["name"]!!.jsonPrimitive.content)
        }
    }

    @Test
    fun `every stamp case of the state stream contract`() {
        val cases = Wire.json.parseToJsonElement(Contracts.text("state-stream.json")).jsonObject["stamp"]!!.jsonArray
        cases.forEach { case ->
            val c = case.jsonObject
            val expect = c["expect"]!!.jsonObject
            assertEquals(
                StatePatchStamp(number(expect["rev"]), number(expect["baseRev"]), expect["sessionId"]?.jsonPrimitive?.contentOrNull),
                SocketFrame.stamp(c["envelope"]!!.jsonObject),
                c["name"]!!.jsonPrimitive.content,
            )
        }
    }

    @Test
    fun `the frame types the runtime sends are told apart and the rest is ignored`() {
        assertIs<SocketFrame.State>(SocketFrame.parse("""{"type":"state","rev":3,"data":{"sessionId":"s"}}"""))
        assertIs<SocketFrame.Patch>(SocketFrame.parse("""{"type":"statePatch","rev":4,"baseRev":3,"data":{}}"""))
        assertEquals(SocketFrame.SessionListUpdated, SocketFrame.parse("""{"type":"sessionListUpdated"}"""))
        assertEquals(SocketFrame.Pong, SocketFrame.parse("""{"type":"pong"}"""))
        assertEquals(SocketFrame.Ignored, SocketFrame.parse("""{"type":"somethingNew"}"""))
        assertEquals(SocketFrame.Ignored, SocketFrame.parse("not json"))
        assertNull((SocketFrame.parse("""{"type":"state","rev":"7","data":{}}""") as SocketFrame.State).rev)
    }

    private fun number(element: JsonElement?): Int? = (element as? JsonPrimitive)?.intOrNull

    private fun JsonPrimitive.int(): Int = intOrNull ?: error("not an int")
}
