package app.mokun.companion.notify

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

class StateSnapshotsTest {
    private fun inbox(rows: String) = StateSnapshots.inboxOf(Json.parseToJsonElement("""{"success":true,"runs":[$rows]}""") as JsonObject).orEmpty()

    @Test
    fun `an inbox row carries the computer's sentence and its verdict on the news`() {
        val (sent, older) = inbox(
            """{"sessionId":"r1","status":"failed","reasonText":"No network.","notifies":false},{"sessionId":"r2","status":"failed","reason":"x:/a"}""",
        )
        assertEquals("No network.", sent.reasonText)
        assertEquals(false, sent.notifies)
        assertEquals(null, older.reasonText)
        assertEquals(null, older.notifies)
    }

    @Test
    fun `a waiting automation is named by the tool's label, never its raw name`() {
        val status = Json.parseToJsonElement(
            """{"waiting":[{"sessionId":"w1","toolName":"mcp__x__send","toolLabel":"Send mail"},{"sessionId":"w2","toolName":"mcp__x__send"}]}""",
        ) as JsonObject
        assertEquals(listOf("Send mail", null), StateSnapshots.waitingOf(status).map { it.askLabel })
    }
}
