package app.mokun.client

import app.mokun.client.api.ActionReply
import app.mokun.client.api.SendResult
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SendResultTest {
    private fun rejected(status: Int, body: String) = SendResult.of(ActionReply.Answered(status, body)) as SendResult.Rejected

    @Test
    fun `a gateway that could not hand the message on has not refused it`() {
        for (status in listOf(429, 502, 503, 504)) {
            val result = rejected(status, """{"error":"runtime_not_running"}""")
            assertTrue(result.notTaken, "status $status")
            assertEquals(null, result.reason)
        }
        assertTrue(rejected(200, "<html>").notTaken)
    }

    @Test
    fun `an error of the computer's own stays a refusal`() {
        val result = rejected(404, """{"error":{"code":404,"message":"No such chat"}}""")
        assertFalse(result.notTaken)
        assertEquals("No such chat", result.reason)
    }
}
