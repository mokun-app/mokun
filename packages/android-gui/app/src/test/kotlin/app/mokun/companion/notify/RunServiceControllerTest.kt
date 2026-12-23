package app.mokun.companion.notify

import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.StopReason
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.Wire
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject

private class FakeRunNotifier : RunNotifier {
    val calls = mutableListOf<String>()
    var last: RunStatus? = null

    override fun start(status: RunStatus) {
        calls += "start"
        last = status
    }

    override fun update(status: RunStatus) {
        calls += "update"
        last = status
    }

    override fun stop() {
        calls += "stop"
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class RunServiceControllerTest {
    private fun state(running: List<String>, focus: String? = null, todos: String = "[]"): CompanionState {
        val activity = running.joinToString(",") { "\"$it\":{\"generating\":true}" }
        return CompanionState.of(Wire.json.parseToJsonElement("""{"sessionId":${focus?.let { "\"$it\"" } ?: "null"},"sessionActivity":{$activity},"todos":$todos}""") as JsonObject)
    }

    private class Env(var visible: Boolean = true, var enabled: Boolean = true, var ended: Boolean = false)

    private fun TestScope.rig(env: Env, notifier: FakeRunNotifier) = RunServiceController(
        notifier,
        RunServiceController.RunFacts({ env.enabled }, { env.visible }, { "Title $it" }, { env.ended }, { env.ended = false }),
        this,
    )

    @Test
    fun `the service starts with the first run and stops with the last`() = runTest {
        val notifier = FakeRunNotifier()
        val controller = rig(Env(), notifier)
        controller.observe(state(emptyList()))
        controller.observe(state(listOf("a")))
        controller.observe(state(listOf("a", "b")))
        controller.observe(state(emptyList()))
        assertEquals(listOf("start", "update", "stop"), notifier.calls)
    }

    @Test
    fun `a run that begins out of sight starts the service only once the app is visible`() = runTest {
        val env = Env(visible = false)
        val notifier = FakeRunNotifier()
        val controller = rig(env, notifier)
        controller.observe(state(listOf("a")))
        assertEquals(emptyList(), notifier.calls)
        env.visible = true
        controller.appVisibilityChanged()
        assertEquals(listOf("start"), notifier.calls)
    }

    @Test
    fun `a service the system ended is not started again during that run`() = runTest {
        val env = Env()
        val notifier = FakeRunNotifier()
        val controller = rig(env, notifier)
        controller.observe(state(listOf("a")))
        env.ended = true
        controller.observe(state(listOf("a")))
        controller.observe(state(listOf("a")))
        assertEquals(listOf("start"), notifier.calls)
        controller.observe(state(emptyList()))
        controller.observe(state(listOf("b")))
        assertEquals(2, notifier.calls.count { it == "start" })
    }

    @Test
    fun `the setting off keeps the service away, and one chat shows its progress`() = runTest {
        val env = Env(enabled = false)
        val notifier = FakeRunNotifier()
        val controller = rig(env, notifier)
        controller.observe(state(listOf("a"), focus = "a"))
        assertEquals(emptyList(), notifier.calls)
        env.enabled = true
        controller.observe(
            state(listOf("a"), focus = "a", todos = """[{"id":"1","content":"x","status":"completed"},{"id":"2","content":"y","status":"in_progress"}]"""),
        )
        assertEquals(1, notifier.last?.progress?.done)
        assertEquals(2, notifier.last?.progress?.total)
        assertEquals("Title a", notifier.last?.title)
    }

    @Test
    fun `a stopped connection ends the notice, a short drop does not, and it returns with the computer`() = runTest {
        val notifier = FakeRunNotifier()
        val controller = rig(Env(), notifier)
        val link = MutableStateFlow<ConnectionState>(ConnectionState.Connected)
        val watching = controller.watchLink(link)
        controller.observe(state(listOf("a")))
        link.value = ConnectionState.Connecting(1)
        advanceTimeBy(60_000)
        runCurrent()
        assertEquals(listOf("start"), notifier.calls.filter { it != "update" })
        advanceTimeBy(10 * 60_000)
        runCurrent()
        assertEquals("stop", notifier.calls.last())
        link.value = ConnectionState.Connected
        runCurrent()
        assertEquals("start", notifier.calls.last())
        link.value = ConnectionState.Stopped(StopReason.TokenRevoked)
        runCurrent()
        assertEquals("stop", notifier.calls.last())
        watching.cancel()
    }

    @Test
    fun `the end of the session ends the notice for good`() = runTest {
        val notifier = FakeRunNotifier()
        val controller = rig(Env(), notifier)
        controller.observe(state(listOf("a")))
        controller.close()
        controller.observe(state(listOf("a")))
        assertEquals(listOf("start", "stop"), notifier.calls)
    }

    @Test
    fun `several chats show a count and no progress`() = runTest {
        val notifier = FakeRunNotifier()
        val controller = rig(Env(), notifier)
        controller.observe(state(listOf("a", "b"), focus = "a"))
        assertEquals(2, notifier.last?.count)
        assertNull(notifier.last?.progress)
    }
}
