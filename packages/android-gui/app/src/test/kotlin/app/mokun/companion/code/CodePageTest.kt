package app.mokun.companion.code

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import app.mokun.kit.link.CodeSurfacePhase
import kotlin.test.assertEquals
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
class CodePageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var again = 0

    private fun show(phase: CodeSurfacePhase, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        SliceFrame(dark, fontScale) { CodePageContent(phase, "harbor-api", { again++ }) }
    }

    @Test
    fun `waking the computer's code runtime`() {
        show(CodeSurfacePhase.Starting)
        compose.onNodeWithTag("CodePage").assertIsDisplayed()
        Shots.save(compose.onRoot(), "p7-code-starting-light")
    }

    @Test
    fun `could not start, dark`() {
        show(CodeSurfacePhase.CouldNotStart, dark = true)
        Shots.save(compose.onRoot(), "p7-code-failed-dark")
    }

    @Test
    fun `could not start at 200 percent`() {
        show(CodeSurfacePhase.CouldNotStart, fontScale = 2f)
        Shots.save(compose.onRoot(), "p7-code-failed-font200")
    }

    @Test
    fun `switched off, in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(CodeSurfacePhase.Disabled)
        Shots.save(compose.onRoot(), "p7-code-disabled-de")
    }

    @Test
    fun `Try again is offered when it failed and asks once per tap`() {
        show(CodeSurfacePhase.Unreachable)
        compose.onNodeWithText("Try again").performClick()
        assertEquals(1, again)
    }

    @Test
    fun `a live runtime draws nothing over the transcript`() {
        show(CodeSurfacePhase.Live)
        assertEquals(0, compose.onAllNodesWithTagCount("CodePage"))
    }

    private fun androidx.compose.ui.test.junit4.AndroidComposeTestRule<*, *>.onAllNodesWithTagCount(tag: String) =
        onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size
}
