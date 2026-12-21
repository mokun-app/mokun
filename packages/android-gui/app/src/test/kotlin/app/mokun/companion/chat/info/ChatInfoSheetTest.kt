package app.mokun.companion.chat.info

import androidx.activity.ComponentActivity
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import app.mokun.client.wire.ChatMessage
import app.mokun.client.wire.CompanionState
import app.mokun.client.wire.MessageCitation
import app.mokun.client.wire.Todo
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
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
class ChatInfoSheetTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val subject = InfoSubject("chat-1", "Trip plan", "p1", "Holidays", "/work/holidays")
    private val state = CompanionState(
        todos = listOf(Todo("1", "Read the brief", "completed"), Todo("2", "Draft the outline", "in_progress"), Todo("3", "Write the guide", "pending")),
        messages = listOf(
            ChatMessage(
                id = "m1",
                role = "assistant",
                citations = listOf(MessageCitation("https://example.org/guide", "Walking guide"), MessageCitation("file:///Users/anna/notes.md")),
                subAgentRun = Json.parseToJsonElement("""{"name":"Researcher","status":"running","startedAt":${System.currentTimeMillis() - 65_000},"spawnToolCallId":"c1","title":"Find sources","brief":"Look up three papers."}""") as JsonObject,
            ),
        ),
        backgroundTasks = Json.parseToJsonElement("""[{"id":"t1","title":"vite dev server","status":"running"}]""") as JsonArray,
    )

    private fun model(select: InfoSlot): ChatInfoViewModel {
        val files = FilesSource { FilesResult.Listed(listOf(ChatFile("artifacts/report.html", 2048, false, FileOrigin.Unknown), ChatFile("uploads/brief.pdf", 90_000, true, FileOrigin.Unknown))) }
        val connectors = object : ConnectorSource {
            override suspend fun connectors(workspaceRoot: String?, projectId: String) = listOf(ConnectorRow("calendar", true), ConnectorRow("notes", false))

            override suspend fun set(projectId: String, name: String, on: Boolean) = Unit
        }
        return ChatInfoViewModel(subject, MutableStateFlow(state), files, connectors).also { it.select(select) }
    }

    private fun show(slot: InfoSlot, dark: Boolean = false, fontScale: Float = 1f) {
        val model = model(slot)
        compose.setContent {
            SliceFrame(dark, fontScale) { ChatInfoContent(model.ui.collectAsState().value, model) }
        }
        compose.waitForIdle()
    }

    @Test
    fun `overview in light`() {
        show(InfoSlot.Overview)
        compose.onNodeWithTag("ChatInfoSheet").assertIsDisplayed()
        Shots.save(compose.onRoot(), "p7-info-overview-light")
    }

    @Test
    fun `overview in dark`() {
        show(InfoSlot.Overview, dark = true)
        Shots.save(compose.onRoot(), "p7-info-overview-dark")
    }

    @Test
    fun `overview at 200 percent`() {
        show(InfoSlot.Overview, fontScale = 2f)
        Shots.save(compose.onRoot(), "p7-info-overview-font200")
    }

    @Test
    fun `overview in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(InfoSlot.Overview)
        Shots.save(compose.onRoot(), "p7-info-overview-de")
    }

    @Test
    fun `agents, files, background and tools pages`() {
        show(InfoSlot.Agents)
        Shots.save(compose.onRoot(), "p7-info-agents")
    }

    @Test
    fun `files page`() {
        show(InfoSlot.Files)
        Shots.save(compose.onRoot(), "p7-info-files")
    }

    @Test
    fun `tools page`() {
        show(InfoSlot.Tools)
        Shots.save(compose.onRoot(), "p7-info-tools")
    }
}
