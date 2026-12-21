package app.mokun.companion.chat.info

import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.MessageCitation
import app.mokun.client.wire.Todo
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.junit.After
import org.junit.Before

private fun obj(text: String) = Json.parseToJsonElement(text) as JsonObject

private fun agentMessage(id: String, status: String, started: Long) =
    ChatMessage(id = id, role = "assistant", subAgentRun = obj("""{"name":"Agent $id","status":"$status","startedAt":$started,"spawnToolCallId":"call-$id"}"""))

@OptIn(ExperimentalCoroutinesApi::class)
class ChatInfoViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val subject = InfoSubject("chat-1", "Trip plan", "p1", "Holidays", "/work/holidays")

    @Before
    fun before() = Dispatchers.setMain(dispatcher)

    @After
    fun after() = Dispatchers.resetMain()

    private class Connectors(var rows: List<ConnectorRow>?) : ConnectorSource {
        val set = mutableListOf<Triple<String, String, Boolean>>()

        override suspend fun connectors(workspaceRoot: String?, projectId: String) = rows

        override suspend fun set(projectId: String, name: String, on: Boolean) {
            set += Triple(projectId, name, on)
        }
    }

    private fun TestScope.model(
        state: MutableStateFlow<CompanionState>,
        files: FilesSource = FilesSource { FilesResult.Listed(emptyList()) },
        connectors: ConnectorSource = Connectors(emptyList()),
    ): ChatInfoViewModel {
        val model = ChatInfoViewModel(subject, state, files, connectors)
        backgroundScope.launch { model.ui.collect { } }
        return model
    }

    @Test
    fun `an empty chat shows no plan and no background page`() = runTest(dispatcher) {
        val ui = model(MutableStateFlow(CompanionState())).ui.first()
        assertNull(ui.plan)
        assertEquals(listOf(InfoSlot.Overview, InfoSlot.Files, InfoSlot.Agents, InfoSlot.Tools), ui.slots)
        assertTrue(ui.running.isEmpty())
        assertEquals("Holidays", ui.projectName)
    }

    @Test
    fun `running agents come first and count on their icon, and the page follows the computer`() = runTest(dispatcher) {
        val state = MutableStateFlow(CompanionState(messages = listOf(agentMessage("a", "completed", 300), agentMessage("b", "running", 100), agentMessage("c", "running", 200))))
        val model = model(state)
        val ui = model.ui.first { it.agents.size == 3 }
        assertEquals(listOf("call-c", "call-b", "call-a"), ui.agents.map { it.callId })
        assertEquals(2, ui.running[InfoSlot.Agents])
        state.value = state.value.copy(messages = listOf(agentMessage("a", "completed", 300), agentMessage("b", "completed", 100), agentMessage("c", "completed", 200)))
        assertNull(model.ui.first { it.agents.none { run -> run.isRunning } }.running[InfoSlot.Agents])
    }

    @Test
    fun `the background page appears only while the chat has tasks`() = runTest(dispatcher) {
        val state = MutableStateFlow(CompanionState())
        val model = model(state)
        model.ui.first { InfoSlot.Background !in it.slots }
        state.value = CompanionState(backgroundTasks = Json.parseToJsonElement("""[{"id":"t1","title":"vite","status":"running"}]""") as JsonArray)
        val ui = model.ui.first { InfoSlot.Background in it.slots }
        assertEquals(1, ui.running[InfoSlot.Background])
        model.select(InfoSlot.Background)
        state.value = CompanionState()
        assertEquals(InfoSlot.Overview, model.ui.first { InfoSlot.Background !in it.slots }.selected, "a page that is gone is not left on screen")
    }

    @Test
    fun `the plan counts what is done and names the step in play`() = runTest(dispatcher) {
        val todos = listOf(Todo("1", "Read the brief", "completed"), Todo("2", "Draft the outline", "in_progress"), Todo("3", "Write", "pending"))
        val ui = model(MutableStateFlow(CompanionState(todos = todos))).ui.first { it.plan != null }
        assertEquals("1/3", ui.plan!!.progress.progressLabel)
        assertEquals("Draft the outline", ui.plan!!.current)
    }

    @Test
    fun `sources are listed once and named by their page`() = runTest(dispatcher) {
        val cites = listOf(MessageCitation("https://example.org/a", "A page"), MessageCitation("https://example.org/a", "A page again"), MessageCitation("file:///Users/anna/n.md"))
        val state = CompanionState(messages = listOf(ChatMessage(id = "m", role = "assistant", citations = cites)))
        val ui = model(MutableStateFlow(state)).ui.first { it.sources.isNotEmpty() }
        assertEquals(listOf("A page", "n.md"), ui.sources.map { it.title })
        assertEquals(listOf(true, false), ui.sources.map { it.opensInBrowser })
    }

    @Test
    fun `files that cannot be listed say so and a retry lists them`() = runTest(dispatcher) {
        var answers = 0
        val files = FilesSource { if (answers++ == 0) FilesResult.Failed else FilesResult.Listed(listOf(ChatFile("artifacts/a.md", 4, false, FileOrigin.Unknown))) }
        val model = model(MutableStateFlow(CompanionState()), files)
        assertTrue(model.ui.first { it.files.failed }.files.files.isEmpty())
        model.loadFiles()
        assertEquals(listOf("artifacts/a.md"), model.ui.first { it.files.files.isNotEmpty() }.files.files.map { it.path })
    }

    @Test
    fun `a connector switch shows at once and is kept per project`() = runTest(dispatcher) {
        val connectors = Connectors(listOf(ConnectorRow("calendar", false), ConnectorRow("notes", true)))
        val model = model(MutableStateFlow(CompanionState()), connectors = connectors)
        model.ui.first { it.tools.connectors != null }
        model.setConnector("calendar", true)
        assertEquals(listOf(true, true), model.ui.first { it.tools.connectors?.all { row -> row.enabled } == true }.tools.connectors!!.map { it.enabled })
        dispatcher.scheduler.advanceUntilIdle()
        assertEquals(listOf(Triple("p1", "calendar", true)), connectors.set)
    }

    @Test
    fun `a computer that does not answer for connectors is told apart from none`() = runTest(dispatcher) {
        val ui = model(MutableStateFlow(CompanionState()), connectors = Connectors(null)).ui.first { it.tools.connectorsLoaded }
        assertNull(ui.tools.connectors)
        assertNotNull(ui.tools)
    }
}
