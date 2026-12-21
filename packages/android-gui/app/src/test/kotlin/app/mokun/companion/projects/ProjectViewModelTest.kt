package app.mokun.companion.projects

import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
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
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.After
import org.junit.Before

/** The computer's side of a project page: a chat list that can change under it, and the project calls. */
private class Computer {
    var projects = """[{"id":"p1","name":"Atlas","workspaceRoot":"/work/atlas","icon":"rocket-launch","color":"teal","pinned":false,"summary":"Maps of the old town","documentCount":3,"instructionMarker":"m"}]"""
    var chats = """[{"id":"c1","title":"Route ideas","updatedAt":2000,"projectId":"p1","projectName":"Atlas"},{"id":"c2","title":"Elsewhere","updatedAt":1000}]"""
    val sent = mutableListOf<Pair<String, JsonObject>>()
    var refuse: String? = null

    val caller = HostCaller { method, params ->
        sent += method to params
        when (method) {
            "listSessions" -> HostReply.Ok(Json.parseToJsonElement("""{"sessions":$chats}""") as JsonObject)
            "listProjects" -> HostReply.Ok(Json.parseToJsonElement("""{"projects":$projects}""") as JsonObject)
            else -> HostReply.Failed
        }
    }

    val line = HostLine { method, params ->
        sent += method to params
        refuse?.let { HostResult.Refused(it) } ?: HostResult.Done(buildJsonObject { put("success", true) })
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class ProjectViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @Before
    fun before() = Dispatchers.setMain(dispatcher)

    @After
    fun after() = Dispatchers.resetMain()

    /** The page as the screen holds it: someone collects its state for as long as it is open. */
    private fun TestScope.page(computer: Computer): Pair<ProjectViewModel, ChatListRepository> {
        val repo = ChatListRepository(computer.caller)
        val model = ProjectViewModel("p1", repo, ProjectCalls(computer.line), MutableStateFlow(null))
        backgroundScope.launch { model.ui.collect { } }
        return model to repo
    }

    @Test
    fun `the page shows the project and only its chats`() = runTest(dispatcher) {
        val computer = Computer()
        val (model, repo) = page(computer)
        repo.refresh()
        val ui = model.ui.first { it.project != null }
        assertEquals("Atlas", ui.project?.name)
        assertEquals(listOf("c1"), ui.chats.map { it.id })
        assertEquals(listOf(ProjectAction.Edit, ProjectAction.Pin, ProjectAction.Archive, ProjectAction.Delete), ui.actions)
        assertTrue(ui.canStartChat)
    }

    @Test
    fun `a rename made on the computer shows when the list is read again`() = runTest(dispatcher) {
        val computer = Computer()
        val (model, repo) = page(computer)
        repo.refresh()
        model.ui.first { it.project != null }
        computer.projects = computer.projects.replace("Atlas", "Atlas North")
        model.refresh()
        advanceUntilIdle()
        assertEquals("Atlas North", model.ui.first { it.project?.name == "Atlas North" }.project?.name)
    }

    @Test
    fun `a project deleted on the computer leaves the page empty, not stale`() = runTest(dispatcher) {
        val computer = Computer()
        val (model, repo) = page(computer)
        repo.refresh()
        model.ui.first { it.project != null }
        computer.projects = "[]"
        model.refresh()
        advanceUntilIdle()
        val ui = model.ui.first { it.project == null && it.loaded }
        assertTrue(ui.actions.isEmpty())
        assertTrue(!ui.canStartChat)
    }

    @Test
    fun `delete asks first and only then sends the folder and id`() = runTest(dispatcher) {
        val computer = Computer()
        val (model, repo) = page(computer)
        repo.refresh()
        model.ui.first { it.project != null }
        model.perform(ProjectAction.Delete)
        advanceUntilIdle()
        assertTrue(model.ui.first { it.confirmDelete }.confirmDelete)
        assertEquals(0, computer.sent.count { it.first == "deleteProject" })
        model.confirmDelete()
        model.ui.first { !it.confirmDelete }
        advanceUntilIdle()
        val call = computer.sent.single { it.first == "deleteProject" }.second
        assertEquals("/work/atlas", (call["workspaceRoot"] as kotlinx.serialization.json.JsonPrimitive).content)
        assertEquals("p1", (call["projectId"] as kotlinx.serialization.json.JsonPrimitive).content)
    }

    @Test
    fun `archive never asks and a refusal comes back as the computer's words`() = runTest(dispatcher) {
        val computer = Computer()
        val (model, repo) = page(computer)
        repo.refresh()
        model.ui.first { it.project != null }
        computer.refuse = "Projects are locked"
        model.perform(ProjectAction.Archive)
        advanceUntilIdle()
        val refused = model.ui.first { it.failure != null }
        assertEquals(ProjectFailure.Refused("Projects are locked"), refused.failure)
        assertTrue(!refused.confirmDelete)
        model.dismissFailure()
        assertNull(model.ui.first { it.failure == null }.failure)
    }

    @Test
    fun `no project calls are offered when the computer allows none`() {
        val project = app.mokun.companion.chats.ChatProjectGroup("p1", "Atlas", emptyList(), "/work/atlas", null, null, false)
        val code = ProjectCalls(HostLine.None, HostSurface.Code)
        assertEquals(emptyList(), ProjectActionPolicy.actions(project, code))
        assertTrue(!ProjectActionPolicy.canCreate(code))
        val archived = project.copy(archived = true)
        assertEquals(listOf(ProjectAction.Restore, ProjectAction.Delete), ProjectActionPolicy.actions(archived, ProjectCalls(HostLine.None)))
        assertNotNull(ProjectActionPolicy.actions(project.copy(workspaceRoot = null), ProjectCalls(HostLine.None)).takeIf { ProjectAction.Delete !in it })
    }
}
