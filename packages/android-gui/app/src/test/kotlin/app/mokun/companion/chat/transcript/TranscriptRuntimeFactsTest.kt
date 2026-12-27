package app.mokun.companion.chat.transcript

import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.kit.run.GenerationNotice
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Test

class TranscriptRuntimeFactsTest {
    private val json = Json { ignoreUnknownKeys = true }

    private fun build(state: String) = TranscriptBuilder.build(json.decodeFromString(CompanionState.serializer(), state))

    @Test
    fun `control rows are not listed and never replace the settled row of their call`() {
        val ui = build(
            """{"sessionId":"s","messages":[
              {"id":"u1","role":"user","text":"Plan the herb beds"},
              {"id":"t1","role":"tool","toolCallId":"c1","text":"done"},
              {"id":"t2","role":"tool","toolCallId":"c1","text":"started","audience":"control"},
              {"id":"s1","role":"assistant","text":"Press Enter to resume","audience":"control"},
              {"id":"a1","role":"assistant","text":"Here is the plan","audience":"user"}]}""",
        )
        assertEquals(listOf("u1", "a1"), ui.rows.map { (it as RowUi.Msg).message.id })
        val step = json.decodeFromString(TurnStepSnapshot.serializer(), """{"id":"x","phase":"completed","title":"Read","toolCallId":"c1"}""")
        assertEquals("t1", ui.tools[step]?.id)
    }

    @Test
    fun `a failed run shows the turn's failure row, and without one the notice unsplit`() {
        val failed = """"sessionId":"s","generationPhase":"failed","generationNotice":"Connection lost: the server went away""""
        val row = build(
            """{$failed,"messages":[{"id":"u1","role":"user","text":"Hi"},
              {"id":"n1","role":"system","text":"raw","noticeKind":"run_failed",
               "noticeArgs":{"title":"Server unreachable","summary":"Start it and try again.","icon":"offline","attempts":3}}]}""",
        )
        assertEquals(GenerationNotice(GenerationNotice.Kind.FAILED, "Server unreachable", "Start it and try again.", "offline"), row.notice)
        val bare = build("""{$failed,"messages":[{"id":"u1","role":"user","text":"Hi"}]}""")
        assertEquals("Connection lost: the server went away", bare.notice?.title)
        assertEquals(null, bare.notice?.detail)
    }
}
