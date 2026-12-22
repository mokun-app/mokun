package app.mokun.companion.automations

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.hasTestTag
import app.mokun.companion.projects.RecordingShell
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.projects.collectAsStateForTest
import app.mokun.companion.support.Shots
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.MutableStateFlow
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
class AutomationsPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val computer = ScriptedComputer()
    private val shell = RecordingShell()
    private val status = MutableStateFlow<JsonObject?>(
        obj(
            """{"waiting":[{"sessionId":"run-1","agent":"digest","title":"Morning digest","projectId":"p1","toolName":"Bash","toolLabel":"Run a command","askId":"call-9"},
              {"sessionId":"run-2","agent":"audit","title":"Dependency audit","projectId":"p1","toolName":"mcp__shop__order","toolLabel":"Place order","askId":"call-3","dryRun":{"hint":"destructive"}}],
              "unreadCount":1,"paused":false,
              "agents":[{"name":"digest","title":"Morning digest","projectId":"p1","paused":false,"nextRunAt":"2026-12-23T07:30:00Z"},
                        {"name":"imported","title":"Shared audit","projectId":"p1","paused":true,"trust":"untrusted"}]}""",
        ),
    )

    private fun show(dark: Boolean = false, fontScale: Float = 1f): AutomationsViewModel {
        val model = AutomationsViewModel(AgentsCalls(computer.line) { }, status, now = { 1_766_400_100_000L })
        compose.setContent {
            val ui = model.ui.collectAsStateForTest()
            SliceFrame(dark, fontScale) { AutomationsContent(ui, model, shell) }
        }
        compose.waitUntil(5_000) { compose.onAllNodesWithTag("Waiting-run-1").fetchSemanticsNodes().isNotEmpty() }
        return model
    }

    private fun scrollTo(tag: String) = compose.onNodeWithTag("AutomationsList").performScrollToNode(hasTestTag(tag))

    private fun shot(name: String) = Shots.save(compose.onRoot(), "p7-automations-$name")

    @Test
    fun `the page in light`() {
        show()
        compose.onNodeWithTag("Waiting-run-1").assertIsDisplayed()
        shot("light")
    }

    @Test
    fun `the page in dark`() {
        show(dark = true)
        shot("dark")
    }

    @Test
    fun `the page at 200 percent font keeps both answers reachable`() {
        show(fontScale = 2f)
        compose.onNodeWithTag("AllowOnce").assertIsDisplayed()
        compose.onNodeWithTag("EndRun").assertIsDisplayed()
        shot("font200")
    }

    @Test
    fun `the page in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show()
        compose.onNodeWithText("Ergebnisse").assertExists()
        shot("de")
    }

    @Test
    fun `Only this time sends the answer to that run and ending asks first`() {
        show()
        compose.onNodeWithTag("AllowOnce").performClick()
        compose.waitUntil(5_000) { computer.methods().contains("resolvePermission") }
        assertEquals("run-1", computer.sent.first { it.first == "resolvePermission" }.third)
        compose.onNodeWithTag("EndRun").performClick()
        compose.onNodeWithText("End this run?").assertExists()
        assertTrue(computer.sent.none { it.first == "cancel" })
    }

    @Test
    fun `a dry run asks to run for real or skip, never to end`() {
        show()
        compose.onNodeWithTag("RunForReal").assertIsDisplayed()
        compose.onNodeWithTag("SkipCall").assertIsDisplayed()
        compose.onNodeWithTag("SkipCall").performClick()
        compose.waitUntil(5_000) { computer.sent.any { it.first == "resolvePermission" && it.third == "run-2" } }
        assertEquals("false", computer.sent.first { it.first == "resolvePermission" }.second["allowed"].toString())
    }

    @Test
    fun `a run opens its chat and a skipped occurrence does not`() {
        show()
        scrollTo("Run-r2")
        compose.onNodeWithTag("Run-r2").performClick()
        assertEquals(listOf("r2"), shell.opened)
        scrollTo("Run-r3")
        compose.onNodeWithTag("Run-r3").performClick()
        assertEquals(listOf("r2"), shell.opened)
    }

    @Test
    fun `a failure shows its plain reason`() {
        show()
        compose.onNodeWithText("reach", substring = true, ignoreCase = true).assertExists()
    }

    @Test
    fun `an automation that needs trust cannot be run from here`() {
        show()
        scrollTo("RunNow-imported")
        compose.onNodeWithTag("RunNow-imported").assertIsNotEnabled()
        compose.onNodeWithTag("RunNow-digest").assertIsEnabled()
    }
}
