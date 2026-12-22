package app.mokun.companion.chat.rail

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class StepBodyTest {
    private val step = Wire.json.decodeFromString(TurnStepSnapshot.serializer(), """{"id":"s1","kind":"tool","phase":"done","title":"Ran a command"}""")

    private fun tool(json: String) = Wire.json.decodeFromString(ChatMessage.serializer(), json)

    @Test
    fun `text the runtime wrote for the model opens nothing`() {
        assertNull(StepBody.of(step, tool("""{"id":"t1","role":"tool","text":"(exit 0: no output)\n[EFFECTS]{\"touched\":[\"trip/list.txt\"]}"}""")))
    }

    @Test
    fun `output the runtime read out opens with it`() {
        val body = StepBody.of(step, tool("""{"id":"t1","role":"tool","text":"raw","presentation":{"detail":{"output":{"preview":"3 files","truncated":false}}}}"""))
        assertEquals("3 files", body?.detail?.output?.preview)
    }
}
