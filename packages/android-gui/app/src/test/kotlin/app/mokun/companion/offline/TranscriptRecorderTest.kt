package app.mokun.companion.offline

import app.mokun.client.wire.Wire
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject

@OptIn(ExperimentalCoroutinesApi::class)
class TranscriptRecorderTest {
    private val dir: File = createTempDirectory("recorder").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun state(id: String?, text: String, generating: Boolean = false, incognito: Boolean = false): JsonObject = Wire.json.parseToJsonElement(
        """{"sessionId":${id?.let { "\"$it\"" } ?: "null"},"generating":$generating,"incognito":$incognito,
            "messages":[{"id":"m1","role":"user","text":"$text"}],"todos":[{"id":"t","content":"step","status":"pending"}]}""",
    ) as JsonObject

    private fun TestScope.rig(): Triple<HostCopy, MutableStateFlow<JsonObject>, TranscriptRecorder> {
        val copy = OfflineCopies(dir, StandardTestDispatcher(testScheduler)).forHost("h")
        val states = MutableStateFlow(JsonObject(emptyMap()))
        val recorder = TranscriptRecorder(copy, this, debounceMillis = 1_000)
        return Triple(copy, states, recorder)
    }

    private fun exists(id: String) = File(dir, "h/messages/$id.json").exists()

    @Test
    fun `a settled chat is written once the stream is quiet`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("a", "first")
        runCurrent()
        advanceTimeBy(900)
        assertFalse(exists("a"))
        states.value = state("a", "second")
        advanceTimeBy(900)
        assertFalse(exists("a"))
        advanceTimeBy(200)
        runCurrent()
        assertTrue(exists("a"))
        assertTrue(File(dir, "h/messages/a.json").readText().contains("second"))
        job.cancel()
    }

    @Test
    fun `a running chat and an incognito chat leave nothing on disk`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("run", "busy", generating = true)
        runCurrent()
        advanceTimeBy(5_000)
        states.value = state("secret", "hush", incognito = true)
        runCurrent()
        advanceTimeBy(5_000)
        runCurrent()
        assertFalse(exists("run"))
        assertFalse(exists("secret"))
        assertEquals(emptyList(), File(dir, "h").walkTopDown().filter { it.isFile }.toList())
        job.cancel()
    }

    @Test
    fun `a chat that turns incognito before its write came is not written`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("a", "text")
        runCurrent()
        advanceTimeBy(500)
        states.value = state("a", "text", incognito = true)
        runCurrent()
        advanceTimeBy(5_000)
        runCurrent()
        assertFalse(exists("a"))
        job.cancel()
    }

    @Test
    fun `a chat that finishes after running is written when it stops`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("a", "ask", generating = true)
        runCurrent()
        advanceTimeBy(3_000)
        assertFalse(exists("a"))
        states.value = state("a", "ask", generating = false)
        runCurrent()
        advanceTimeBy(1_100)
        runCurrent()
        assertTrue(exists("a"))
        job.cancel()
    }

    @Test
    fun `leaving a chat writes it at once instead of losing it`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("a", "one")
        runCurrent()
        advanceTimeBy(300)
        states.value = state("b", "two")
        runCurrent()
        assertTrue(exists("a"))
        advanceTimeBy(1_100)
        runCurrent()
        assertTrue(exists("b"))
        job.cancel()
    }

    @Test
    fun `a state without a chat or messages writes nothing`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state(null, "x")
        runCurrent()
        states.value = Wire.json.parseToJsonElement("""{"sessionId":"e","messages":[]}""") as JsonObject
        runCurrent()
        advanceTimeBy(3_000)
        runCurrent()
        assertNull(File(dir, "h").listFiles()?.firstOrNull { it.isFile })
        assertFalse(exists("e"))
        job.cancel()
    }

    @Test
    fun `flush writes what waits without waiting for the quiet time`() = runTest {
        val (_, states, recorder) = rig()
        val job = recorder.watch(states)
        states.value = state("a", "x")
        runCurrent()
        recorder.flush()
        runCurrent()
        assertTrue(exists("a"))
        job.cancel()
    }
}
