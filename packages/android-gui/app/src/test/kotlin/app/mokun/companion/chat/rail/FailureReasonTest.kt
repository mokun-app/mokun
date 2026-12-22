package app.mokun.companion.chat.rail

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FailureReasonTest {
    private fun step(json: String) = Wire.json.decodeFromString(TurnStepSnapshot.serializer(), json)

    private fun tool(json: String) = Wire.json.decodeFromString(ChatMessage.serializer(), json)

    private val run = step("""{"id":"s1","kind":"tool","phase":"failed","title":"Ran a command","subtitle":"npm run e2e"}""")

    @Test
    fun `the runtime's own reason wins over the raw output`() {
        val message = tool("""{"id":"t1","role":"tool","text":"exit 1","presentation":{"detail":{"failure":"Port 5173 is in use\nsecond line"}}}""")
        assertEquals("Port 5173 is in use", failureReason(run, message))
    }

    @Test
    fun `a machine payload is never the reason`() {
        val bare = step("""{"id":"s1","kind":"tool","phase":"failed","title":"Ran a command"}""")
        assertNull(failureReason(bare, tool("""{"id":"t1","role":"tool","text":"{\"code\": 1}"}""")))
    }

    @Test
    fun `the target stands before the reason once`() {
        assertEquals("npm run e2e: Port 5173 is in use", failureWithTarget(run, "Port 5173 is in use"))
        assertEquals("npm run e2e stopped", failureWithTarget(run, "npm run e2e stopped"))
    }
}
