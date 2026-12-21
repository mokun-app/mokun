package app.mokun.companion.chat.info

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject

private fun obj(text: String) = Json.parseToJsonElement(text) as JsonObject

class InfoModelsTest {
    @Test
    fun `a sub-agent run reads with its steps, usage and timing`() {
        val run = SubAgentRun.of(
            "m1",
            obj(
                """{"agentId":"a1","name":"Researcher","icon":"espresso","spawnToolCallId":"call-9","title":" Find sources ","status":"running",
                "brief":"Look up three papers.","startedAt":1000,"activity":"Reading page","omittedSteps":2,"turns":4,
                "steps":[{"id":"s1","title":"Search","subtitle":"web","phase":"completed"},{"title":"Open","phase":"running"}],
                "usage":{"promptTokens":1200,"completionTokens":300,"costUsd":0.05}}""",
            ),
        )!!
        assertEquals("call-9", run.callId)
        assertEquals("Find sources", run.title)
        assertTrue(run.isRunning)
        assertEquals(listOf("s1", "1"), run.steps.map { it.id })
        assertEquals(2, run.omittedSteps)
        assertEquals(1500L, (run.promptTokens ?: 0) + (run.completionTokens ?: 0))
        assertEquals(0.05, run.costUsd)
    }

    @Test
    fun `a run without a name, and a status this build does not know`() {
        assertNull(SubAgentRun.of("m", obj("""{"status":"running"}""")))
        assertEquals(RunState.Interrupted, SubAgentRun.of("m", obj("""{"name":"X","status":"paused-by-aliens"}"""))!!.state)
    }

    @Test
    fun `background tasks carry only a title and a state`() {
        val tasks = BackgroundTask.all(Json.parseToJsonElement("""[{"id":"t1","title":"npm","status":"running","startedAtMs":5},{"id":"t2","status":"killed"},{"title":"no id"},"junk"]""") as JsonArray)
        assertEquals(listOf("t1", "t2"), tasks.map { it.id })
        assertEquals(listOf(TaskState.Running, TaskState.Stopped), tasks.map { it.state })
        assertEquals("", tasks[1].title)
    }

    @Test
    fun `a chat's files leave out the library of other chats and designs`() {
        val listing = obj(
            """{"artifacts":[
            {"path":"artifacts/report.html","size":2048},
            {"path":"uploads/brief.pdf","size":10,"inContext":true},
            {"path":"library/kept/a.md","origin":{"kind":"chat","sessionId":"chat-1"}},
            {"path":"library/other/b.md","origin":{"kind":"chat","sessionId":"chat-2"}},
            {"path":"library/design/c.html","origin":{"kind":"design","designName":"Poster"}},
            {"size":3}]}""",
        )
        val files = ChatFile.all(listing, "chat-1")
        assertEquals(listOf("artifacts/report.html", "uploads/brief.pdf", "library/kept/a.md"), files.map { it.path })
        assertEquals(FileKind.Upload, files[1].kind)
        assertTrue(files[1].inContext)
        assertTrue(files[2].isKept)
        assertFalse(files[0].isKept)
        assertEquals("report.html", files[0].name)
    }

    @Test
    fun `a source without a title is named by its file or host`() {
        assertEquals("notes.md", SourceName.of("file:///Users/anna/work/notes.md"))
        assertEquals("example.org", SourceName.of("https://example.org/page?q=1"))
        assertTrue(SourceName.isWeb("HTTPS://example.org"))
        assertFalse(SourceName.isWeb("file:///x"))
    }

    @Test
    fun `durations read the same in every language`() {
        assertEquals("0:07", InfoFormat.duration(7_400))
        assertEquals("12:03", InfoFormat.duration(723_000))
        assertEquals("1:02:03", InfoFormat.duration(3_723_000))
        assertEquals("0:00", InfoFormat.duration(-5))
    }
}
