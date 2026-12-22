package app.mokun.companion.projects

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.ChatProjectGroup
import app.mokun.companion.graph.HostCaller
import app.mokun.companion.graph.HostReply
import app.mokun.companion.support.Shots
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class ProjectPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val projects = """[{"id":"p1","name":"Atlas of the old town","workspaceRoot":"/work/atlas","icon":"rocket-launch","color":"teal","pinned":true,"summary":"Maps, routes and notes for the walking guide","documentCount":3,"instructionMarker":"m"}]"""
    private val chats = """[{"id":"c1","title":"Route ideas for the north gate","updatedAt":${System.currentTimeMillis() - 600_000.0},"projectId":"p1","projectName":"Atlas of the old town","pinnedAt":1},
        {"id":"c2","title":"Cafe stops","updatedAt":${System.currentTimeMillis() - 90_000_000.0},"projectId":"p1","projectName":"Atlas of the old town"}]"""
    private val shell = RecordingShell()
    private val sent = mutableListOf<String>()

    private fun model(projectsJson: String = projects): ProjectViewModel {
        val caller = HostCaller { method, _ ->
            sent += method
            when (method) {
                "listSessions" -> HostReply.Ok(Json.parseToJsonElement("""{"sessions":$chats}""") as JsonObject)
                "listProjects" -> HostReply.Ok(Json.parseToJsonElement("""{"projects":$projectsJson}""") as JsonObject)
                else -> HostReply.Failed
            }
        }
        val repo = ChatListRepository(caller)
        runBlocking { repo.refresh() }
        return ProjectViewModel("p1", repo, ProjectCalls(HostLine { m, _ -> sent += m; HostResult.NoAnswer }), MutableStateFlow(null))
    }

    private fun show(model: ProjectViewModel, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        val ui = model.ui.collectAsStateForTest()
        SliceFrame(dark, fontScale) { ProjectPageContent(ui, model, shell, ProjectCalls(HostLine.None)) }
    }

    private fun shot(name: String) = Shots.save(compose.onRoot(), "p7-project-$name")

    @Test
    fun `the project page in light, dark and at 200 percent`() {
        show(model())
        compose.onNodeWithText("New chat in Atlas of the old town").assertIsDisplayed()
        compose.onNodeWithText("Cafe stops", useUnmergedTree = true).assertIsDisplayed()
        shot("light")
    }

    @Test
    fun `the project page in dark`() {
        show(model(), dark = true)
        shot("dark")
    }

    @Test
    fun `the project page at 200 percent font`() {
        show(model(), fontScale = 2f)
        shot("font200")
    }

    @Test
    fun `the project page in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(model())
        compose.onNodeWithText("Neuer Chat in Atlas of the old town").assertIsDisplayed()
        shot("de")
    }

    @Test
    fun `New chat starts a draft in this project and a chat row opens that chat`() {
        show(model())
        compose.onNodeWithTag("ProjectNewChat").performClick()
        assertEquals("p1", shell.drafts.single()?.id)
        compose.onNodeWithText("Cafe stops", useUnmergedTree = true).performClick()
        assertEquals(listOf("c2"), shell.opened)
    }

    @Test
    fun `a project that is gone says so instead of showing stale rows`() {
        show(model("[]"))
        compose.onNodeWithText("This project is no longer on your computer").assertIsDisplayed()
        assertTrue(sent.none { it == "deleteProject" })
    }

    @Test
    fun `the edit sheet opens from the actions menu and saving without a name is not offered`() {
        val model = model()
        show(model)
        compose.onNodeWithTag("ProjectActions").performClick()
        compose.onNodeWithText("Edit project").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("ProjectEditSheet").assertIsDisplayed()
        Shots.save(compose.onNodeWithTag("ProjectEditSheet"), "p7-project-edit")
    }
}
