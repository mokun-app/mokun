package app.mokun.companion.library

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.projects.HostLine
import app.mokun.companion.projects.HostResult
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.projects.collectAsStateForTest
import app.mokun.companion.support.Shots
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.MutableStateFlow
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
class LibraryPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val now = System.currentTimeMillis().toDouble()
    private val listed = """{"success":true,"truncated":true,
      "projects":[{"id":"p1","name":"Atlas of the old town"},{"id":"p2","name":"Cafe guide"}],
      "entries":[
       {"path":"artifacts/walk.md","area":"session","modifiedAt":${now - 3_600_000},"projectId":"p1","sessionId":"c1","sessionTitle":"Route ideas for the north gate","inContext":true},
       {"path":"library/map.png","area":"library","modifiedAt":${now - 86_400_000},"projectId":"p1","sessionId":"c1","origin":{"kind":"design","designName":"Atlas map"}},
       {"path":"artifacts/board.html","area":"session","modifiedAt":${now - 7_200_000},"projectId":"p2","sessionId":"c2","sessionTitle":"Opening hours board","specKind":"dashboard"},
       {"path":"docs/old.txt","area":"project","modifiedAt":${now - 900_000_000},"projectId":"p2"}]}"""
    private val calls = mutableListOf<String>()

    private fun model(reply: HostResult<JsonObject> = HostResult.Done(Json.parseToJsonElement(listed) as JsonObject)): LibraryViewModel {
        val line = HostLine { method, _ -> calls += method; reply }
        return LibraryViewModel(line, MutableStateFlow(listOf(SessionSummary("c1", projectId = "p1"), SessionSummary("c2", projectId = "p2"))))
    }

    private val opened = mutableListOf<String>()

    private fun show(model: LibraryViewModel, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        val ui = model.ui.collectAsStateForTest()
        SliceFrame(dark, fontScale) { LibraryContent(ui, model, "Mac", { opened += it.entry.path }) }
    }

    private fun shot(name: String) = Shots.save(compose.onRoot(), "library-$name")

    @Test
    fun `the library in light, with filters, rows and the truncated note`() {
        show(model())
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().size == 4 }
        compose.onNodeWithText("All 4").assertIsDisplayed()
        compose.onNodeWithText("Atlas of the old town 2").assertIsDisplayed()
        compose.onNodeWithText("Only the newest files are listed.").assertIsDisplayed()
        shot("light")
    }

    @Test
    fun `the library in dark and at 200 percent`() {
        show(model(), dark = true)
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().isNotEmpty() }
        shot("dark")
    }

    @Test
    fun `the library at 200 percent font`() {
        show(model(), fontScale = 2f)
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().isNotEmpty() }
        shot("font200")
    }

    @Test
    fun `the library in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(model())
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Nur die neuesten Dateien sind aufgeführt.", substring = true).assertIsDisplayed()
        shot("de")
    }

    @Test
    fun `a tap on a file that a chat can serve opens it, a file only the computer holds opens nothing`() {
        show(model())
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().size == 4 }
        compose.onNodeWithText("walk.md").performClick()
        assertEquals(listOf("artifacts/walk.md"), opened)
        compose.onNodeWithText("Open it on your Mac.").assertIsDisplayed()
        compose.onNodeWithText("old.txt").performClick()
        assertEquals(1, opened.size)
    }

    @Test
    fun `search narrows the list and a miss says so`() {
        show(model())
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().size == 4 }
        compose.onNodeWithTag("LibrarySearch").performTextInput("opening")
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().size == 1 }
        compose.onNodeWithTag("LibrarySearch").performTextInput("zzz")
        compose.onNodeWithText("No matching files").assertIsDisplayed()
    }

    @Test
    fun `a library that cannot be read offers a retry and then loads`() {
        var answer: HostResult<JsonObject> = HostResult.NoAnswer
        val line = HostLine { method, _ -> calls += method; answer }
        val model = LibraryViewModel(line, MutableStateFlow(emptyList()))
        show(model)
        compose.onNodeWithText("Couldn't load the Library").assertIsDisplayed()
        shot("failed")
        answer = HostResult.Done(Json.parseToJsonElement(listed) as JsonObject)
        compose.onNodeWithText("Try again").performClick()
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("LibraryRow").fetchSemanticsNodes().isNotEmpty() }
        assertTrue(calls.count { it == "listProjectArtifacts" } == 2)
    }

    @Test
    fun `an empty library says what shows up here`() {
        show(model(HostResult.Done(Json.parseToJsonElement("""{"entries":[],"projects":[]}""") as JsonObject)))
        compose.onNodeWithText("No files yet").assertIsDisplayed()
        compose.onNodeWithText("Files your chats make and save show up here.").assertIsDisplayed()
    }
}
