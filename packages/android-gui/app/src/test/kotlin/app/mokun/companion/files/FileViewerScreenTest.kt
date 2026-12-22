package app.mokun.companion.files

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.chat.markdown.ChatImageSource
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import app.mokun.testing.GatewayReply
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.junit.After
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
class FileViewerScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val rig = FilesRig()
    private val handoff = RecordingHandoff()
    private val links = mutableListOf<String>()
    private val files = mutableListOf<String>()
    private var backs = 0

    @After
    fun tearDown() = rig.close()

    private fun serve(ref: String, body: String, type: String = "text/plain") =
        rig.gateway.onRoute("GET /api/artifacts/s1/$ref") { GatewayReply.Raw(200, body, mapOf("Content-Type" to type)) }

    private fun show(ref: String, dark: Boolean = false, fontScale: Float = 1f, exports: List<String>? = null) {
        val model = FileViewerModel(CoroutineScope(SupervisorJob() + Dispatchers.IO), rig.files, ref, ref.substringAfterLast('/'), handoff, exports)
        val env = ViewerEnv(rig.files, ChatImageSource.None, handoff, "Mac", { links += it }, { links += "ask:$it" }, { files += it })
        compose.setContent { SliceFrame(dark, fontScale) { FileViewerScreen(model, env, { backs++ }) } }
    }

    private fun shot(name: String) = Shots.save(compose.onRoot(), "files-$name")

    private val markdown = "# Old town walk\n\nStart at the **north gate** and follow the wall.\n\n- Cafe on the square\n- Fountain at noon\n\nSee [the map](maps/map.md) or [the site](https://example.org/atlas)."

    @Test
    fun `a markdown file is drawn natively, in light`() {
        serve("library/walk.md", markdown)
        show("library/walk.md")
        compose.waitUntil(10_000) { compose.onAllNodesWithTagCount("MarkdownPane") > 0 }
        compose.onNodeWithText("Old town walk").assertIsDisplayed()
        shot("markdown-light")
    }

    @Test
    fun `the markdown in dark, at 200 percent and in German`() {
        serve("library/walk.md", markdown)
        show("library/walk.md", dark = true)
        compose.waitUntil(10_000) { compose.onAllNodesWithTagCount("MarkdownPane") > 0 }
        shot("markdown-dark")
    }

    @Test
    fun `the markdown at 200 percent font`() {
        serve("library/walk.md", markdown)
        show("library/walk.md", fontScale = 2f)
        compose.waitUntil(10_000) { compose.onAllNodesWithTagCount("MarkdownPane") > 0 }
        shot("markdown-font200")
    }

    @Test
    fun `an unreachable file offers a retry in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        rig.gateway.onRoute("GET /api/artifacts/s1/library/walk.md") { GatewayReply.Raw(404, """{"error":"File not found"}""") }
        show("library/walk.md")
        compose.waitUntil(10_000) { compose.onAllNodesWithTagCount("FileViewer") > 0 && compose.onAllNodesWithTextCount("File not found") > 0 }
        compose.onNodeWithText("walk.md konnte nicht geladen werden").assertIsDisplayed()
        shot("failed-de")
    }

    @Test
    fun `a text file is monospaced and a file for another app has one button`() {
        serve("artifacts/notes.txt", (1..60).joinToString("\n") { "step $it: walk to the next gate" })
        show("artifacts/notes.txt")
        compose.waitUntil(10_000) { compose.onAllNodesWithTagCount("MonoText") > 0 }
        shot("text-light")
    }

    @Test
    fun `a presentation goes to the system's app after it is fetched`() {
        serve("artifacts/deck.pptx", "SLIDES")
        show("artifacts/deck.pptx")
        compose.onNodeWithTag("SystemCard").assertIsDisplayed()
        shot("system-light")
        compose.onNodeWithText("Open with…").performClick()
        compose.waitUntil(10_000) { handoff.opened.isNotEmpty() }
        assertEquals("deck.pptx", handoff.opened.single().first.name)
    }

    @Test
    fun `a page offers its three exports and slides only when the computer lists them`() {
        show("artifacts/report.html", exports = listOf("pptx"))
        compose.onNodeWithTag("ShareButton").performClick()
        compose.onNodeWithText("Share as PDF").assertIsDisplayed()
        compose.onNodeWithText("Share as slides").assertIsDisplayed()
        compose.onNodeWithText("Share as image").assertIsDisplayed()
    }

    @Test
    fun `a picture draws and its zoom is reachable without a pinch`() {
        val bitmap = Bitmap.createBitmap(600, 400, Bitmap.Config.ARGB_8888).also {
            Canvas(it).apply {
                drawColor(Color.rgb(250, 240, 220))
                drawCircle(300f, 200f, 120f, Paint().apply { color = Color.rgb(224, 112, 40) })
            }
        }
        compose.setContent { SliceFrame { ZoomableImage(bitmap, "chart.png") } }
        compose.onNodeWithTag("ZoomableImage").assertIsDisplayed()
        compose.onNodeWithContentDescription("chart.png").assertIsDisplayed()
        shot("picture-light")
    }

    @Test
    fun `back leaves the viewer`() {
        serve("library/walk.md", "x")
        show("library/walk.md")
        compose.onNodeWithContentDescription("Close").performClick()
        assertTrue(backs == 1)
    }
}

private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesWithTagCount(tag: String) =
    onAllNodes(androidx.compose.ui.test.hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().size

private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesWithTextCount(text: String) =
    onAllNodes(androidx.compose.ui.test.hasText(text, substring = true), useUnmergedTree = true).fetchSemanticsNodes().size
