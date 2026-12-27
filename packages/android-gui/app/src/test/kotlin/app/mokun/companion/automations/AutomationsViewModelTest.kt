package app.mokun.companion.automations

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

@OptIn(ExperimentalCoroutinesApi::class)
class AutomationsViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val computer = ScriptedComputer()
    private val status = MutableStateFlow<JsonObject?>(obj("""{"waiting":[],"unreadCount":1,"paused":false,"agents":[{"name":"digest","title":"Morning digest","projectId":"p1","paused":false}]}"""))
    private var refreshes = 0

    /** Main is the test dispatcher for the length of one scenario, whatever runs the lifecycle annotations. */
    private fun scenario(body: suspend TestScope.() -> Unit) {
        Dispatchers.setMain(dispatcher)
        try {
            runTest(dispatcher) { body() }
        } finally {
            Dispatchers.resetMain()
        }
    }

    private fun TestScope.model(): AutomationsViewModel {
        val model = AutomationsViewModel(AgentsCalls(computer.line) { refreshes++ }, status, now = { 1_766_400_100_000L })
        backgroundScope.launch { model.ui.collect { } }
        return model
    }

    private val waitingStatus = """{"waiting":[{"sessionId":"run-1","agent":"digest","title":"Morning digest","projectId":"p1","toolName":"Bash","toolLabel":"Run a command","askId":"call-9"}],"unreadCount":1,"paused":false,"agents":[]}"""

    @Test
    fun `the roster and the results are read when the page opens`() = scenario {
        val model = model()
        advanceUntilIdle()
        val ui = model.ui.value
        assertEquals(listOf("Morning digest", "Shared audit"), ui.agents.map { it.agent.title })
        assertEquals(listOf("r1", "r2", "r3"), ui.runs.map { it.id })
        assertEquals(LoadState.Loaded, ui.runsState)
        assertEquals(listOf(true, true, false), ui.runs.map { it.opensChat })
    }

    @Test
    fun `a failed read says so instead of showing an empty list as a fact`() = scenario {
        computer.reply = { method, _ -> if (method == "listAgentInbox") AgentsReply.NoAnswer else null }
        val model = model()
        advanceUntilIdle()
        assertEquals(LoadState.Failed, model.ui.value.runsState)
        assertEquals(LoadState.Loaded, model.ui.value.agentsState)
        computer.reply = { _, _ -> null }
        model.retryRuns()
        advanceUntilIdle()
        assertEquals(LoadState.Loaded, model.ui.value.runsState)
    }

    @Test
    fun `a slow answer for the old filter never lands over the new one`() = scenario {
        val slow = CompletableDeferred<Unit>()
        computer.gate = { method, params -> if (method == "listAgentInbox" && (params["filter"] as JsonPrimitive).content == "all" && computer.sent.count { it.first == "listAgentInbox" } > 1) slow.await() }
        val model = model()
        advanceUntilIdle()
        computer.gate = { method, params -> if (method == "listAgentInbox" && (params["filter"] as JsonPrimitive).content == "all") slow.await() }
        computer.inbox = """[{"sessionId":"old","agent":"d","title":"Old","status":"completed","startedAt":1}]"""
        status.value = obj(waitingStatus)
        advanceUntilIdle()
        computer.inbox = """[{"sessionId":"problem","agent":"d","title":"Problem","status":"failed","problem":true,"startedAt":2}]"""
        model.setFilter(InboxFilter.Problems)
        advanceUntilIdle()
        slow.complete(Unit)
        advanceUntilIdle()
        assertEquals(listOf("problem"), model.ui.value.runs.map { it.id })
        assertEquals(InboxFilter.Problems, model.ui.value.filter)
    }

    @Test
    fun `a new unread count or a new waiting run reads the results again`() = scenario {
        val model = model()
        advanceUntilIdle()
        val before = computer.sent.count { it.first == "listAgentInbox" }
        status.value = obj(waitingStatus)
        advanceUntilIdle()
        assertEquals(before + 1, computer.sent.count { it.first == "listAgentInbox" })
        assertEquals(listOf("run-1"), model.ui.value.waiting.map { it.sessionId })
    }

    @Test
    fun `Only this time answers, marks the run busy meanwhile and reads the results again`() = scenario {
        status.value = obj(waitingStatus)
        val release = CompletableDeferred<Unit>()
        val model = model()
        advanceUntilIdle()
        computer.gate = { method, _ -> if (method == "resolvePermission") release.await() }
        val item = model.ui.value.waiting.single()
        model.answer(item, WaitingChoice.Once)
        advanceUntilIdle()
        assertEquals(setOf("run-1"), model.ui.value.busy)
        model.answer(item, WaitingChoice.Once)
        advanceUntilIdle()
        assertEquals(1, computer.sent.count { it.first == "resolvePermission" })
        release.complete(Unit)
        advanceUntilIdle()
        assertTrue(model.ui.value.busy.isEmpty())
        assertNull(model.ui.value.notice)
        assertEquals("run-1", computer.sent.first { it.first == "resolvePermission" }.third)
    }

    @Test
    fun `ending a run asks first and only the confirmation stops it`() = scenario {
        status.value = obj(waitingStatus)
        val model = model()
        advanceUntilIdle()
        val item = model.ui.value.waiting.single()
        model.askToEnd(item)
        advanceUntilIdle()
        assertEquals(item, model.ui.value.ending)
        assertTrue(computer.sent.none { it.first == "cancel" })
        model.dismissEnd()
        advanceUntilIdle()
        assertTrue(computer.sent.none { it.first == "cancel" })
        model.askToEnd(item)
        model.confirmEnd()
        advanceUntilIdle()
        assertEquals(listOf("resolvePermission", "cancel"), computer.methods().filter { it == "resolvePermission" || it == "cancel" })
        assertNull(model.ui.value.ending)
    }

    @Test
    fun `a refused answer is shown, and the stale one in its own words`() = scenario {
        status.value = obj(waitingStatus)
        computer.reply = { method, _ -> if (method == "resolvePermission") computer.ok("""{"success":false,"error":"stale_ask"}""") else null }
        val model = model()
        advanceUntilIdle()
        model.answer(model.ui.value.waiting.single(), WaitingChoice.Once)
        advanceUntilIdle()
        assertEquals(AgentFailure.Stale, model.ui.value.notice)
        model.dismissNotice()
        advanceUntilIdle()
        assertNull(model.ui.value.notice)
    }

    @Test
    fun `Run now opens the new run chat, and a blocked start shows its problems`() = scenario {
        computer.reply = { method, _ -> if (method == "runAgent") computer.ok("""{"success":true,"sessionId":"run-42"}""") else null }
        val model = model()
        advanceUntilIdle()
        val opened = mutableListOf<Pair<String, String>>()
        model.runNow(model.ui.value.agents.first()) { id, title -> opened += id to title }
        advanceUntilIdle()
        assertEquals(listOf("run-42" to "Morning digest"), opened)
        computer.reply = { method, _ -> if (method == "runAgent") computer.ok("""{"success":false,"blocked":{"problems":[{"code":"needs_trust"}]}}""") else null }
        model.runNow(model.ui.value.agents.first()) { id, title -> opened += id to title }
        advanceUntilIdle()
        assertEquals(1, opened.size)
        assertEquals(AgentFailure.Unworded, model.ui.value.notice)
    }

    @Test
    fun `the switch pauses the automation in its scope and the roster is read again`() = scenario {
        val model = model()
        advanceUntilIdle()
        val reads = computer.sent.count { it.first == "listAgents" }
        model.setPaused(model.ui.value.agents.first(), true)
        advanceUntilIdle()
        val call = computer.sent.last { it.first == "setAgentPaused" }.second
        assertEquals("project", (call["scope"] as JsonPrimitive).content)
        assertEquals(reads + 1, computer.sent.count { it.first == "listAgents" })
    }

    @Test
    fun `the roster is read again when the pushed status changes`() = scenario {
        val model = model()
        advanceUntilIdle()
        computer.roster = """[{"name":"digest","title":"Morning digest","source":"project","projectId":"p1","status":"running","statusLabel":"Running"}]"""
        status.value = obj("""{"paused":false,"waiting":[],"agents":[{"name":"digest","projectId":"p1","status":"running"}]}""")
        advanceUntilIdle()
        assertEquals(RowStatus("running", "Running"), model.ui.value.agents.single().status)
    }

    @Test
    fun `pausing everything follows the state the computer pushes`() = scenario {
        val model = model()
        advanceUntilIdle()
        model.setAllPaused(true)
        advanceUntilIdle()
        assertEquals("true", (computer.sent.last { it.first == "setAgentsPaused" }.second["paused"] as JsonPrimitive).content)
        assertEquals(false, model.ui.value.paused)
        status.value = obj("""{"paused":true,"waiting":[],"agents":[]}""")
        advanceUntilIdle()
        assertTrue(model.ui.value.paused)
        assertNotNull(model.ui.value.agents.firstOrNull())
    }

    @Test
    fun `pull to refresh reads both lists and says when it is done`() = scenario {
        val model = model()
        advanceUntilIdle()
        val before = computer.sent.size
        model.refresh()
        advanceUntilIdle()
        assertEquals(before + 2, computer.sent.size)
        assertEquals(false, model.ui.first().refreshing)
    }
}
