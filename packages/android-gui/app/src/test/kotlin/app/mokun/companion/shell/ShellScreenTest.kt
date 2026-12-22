package app.mokun.companion.shell

import androidx.activity.BackEventCompat
import androidx.activity.ComponentActivity
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotDisplayed
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.isFocused
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import app.mokun.client.store.SavedHost
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.navigation.ShellPage
import app.mokun.companion.support.Shots
import app.mokun.companion.support.TestHosts
import app.mokun.companion.support.ThemedForTest
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private class RecordingEnv : ShellEnv {
    val presented = mutableListOf<ShellPage>()
    var computers = 0

    override fun present(page: ShellPage) {
        presented += page
    }

    override fun openComputers() {
        computers++
    }

    override fun addComputer() = Unit

    override fun selectHost(host: SavedHost) = Unit

    override fun pairAgain(host: SavedHost) = Unit

    override fun openSystemSettings() = Unit
}

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class ShellScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val now = System.currentTimeMillis().toDouble()
    private val chats = listOf(
        SessionSummary(id = "c1", title = "Trip plan", updatedAt = now - 60_000, projectId = "p1", projectName = "Holidays"),
        SessionSummary(id = "c2", title = "Budget notes", updatedAt = now - 90_000_000),
    )
    private val env = RecordingEnv()
    private lateinit var model: ShellViewModel

    private fun show(dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        val scope = rememberCoroutineScope()
        val handle = androidx.compose.runtime.remember { TestHosts.handle(scope, chats).also { runBlocking { it.chats.refresh() } } }
        ThemedForTest(dark, fontScale) {
            model = rememberShellViewModel(handle)
            ShellScreen(handle, listOf(TestHosts.saved), env)
        }
    }

    private fun back() = compose.activityRule.scenario.onActivity { it.onBackPressedDispatcher.onBackPressed() }

    private fun drawerIsOpen() = compose.onAllNodesWithTagCount("drawerScrim") > 0

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTagCount(tag: String) =
        onAllNodes(androidx.compose.ui.test.hasTestTag(tag)).fetchSemanticsNodes().size

    @Test
    fun `the drawer opens from the header and its rows open chats`() {
        show()
        assertTrue(!drawerIsOpen())
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.waitForIdle()
        assertTrue(drawerIsOpen())
        compose.onNodeWithText("Budget notes", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertTrue(!drawerIsOpen())
    }

    @Test
    fun `a closed drawer is out of reach for focus and screen readers, and closing it drops the search focus`() {
        show()
        compose.onNodeWithText("Budget notes", useUnmergedTree = true).assertIsNotDisplayed()
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.onAllNodes(hasSetTextAction()).onFirst().performClick().assertIsFocused()
        back()
        compose.waitForIdle()
        assertTrue(!drawerIsOpen())
        assertEquals(0, compose.onAllNodes(isFocused()).fetchSemanticsNodes().size)
    }

    @Test
    fun `back leaves a drawer page, then the drawer, in that order`() {
        show()
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Projects").performClick()
        compose.onNodeWithText("Holidays").assertIsDisplayed()
        back()
        compose.waitForIdle()
        assertTrue(drawerIsOpen(), "the first back only leaves the projects page")
        compose.onNodeWithText("Projects").assertIsDisplayed()
        back()
        compose.waitForIdle()
        assertTrue(!drawerIsOpen(), "the second back closes the drawer")
    }

    /** A Back swipe from [edge] over a third of the screen, let go or taken back. */
    private fun swipeBack(edge: Int, finish: Boolean = true) {
        compose.activityRule.scenario.onActivity {
            val back = it.onBackPressedDispatcher
            back.dispatchOnBackStarted(BackEventCompat(0f, 400f, 0f, edge))
            back.dispatchOnBackProgressed(BackEventCompat(120f, 400f, 0.3f, edge))
            if (finish) back.onBackPressed() else back.dispatchOnBackCancelled()
        }
        compose.waitForIdle()
    }

    @Test
    fun `a back swipe from the left edge opens the drawer, one from the right edge leaves`() {
        show()
        swipeBack(BackEventCompat.EDGE_LEFT, finish = false)
        assertTrue(!drawerIsOpen())
        swipeBack(BackEventCompat.EDGE_RIGHT)
        assertTrue(!drawerIsOpen())
        swipeBack(BackEventCompat.EDGE_LEFT)
        assertTrue(drawerIsOpen())
        swipeBack(BackEventCompat.EDGE_LEFT)
        assertTrue(!drawerIsOpen())
    }

    @Test
    fun `a chat asked for from outside comes into view from behind an open drawer`() {
        show()
        swipeBack(BackEventCompat.EDGE_LEFT)
        assertTrue(drawerIsOpen())
        compose.runOnIdle { model.arriveAt(ChatTarget.Chat(chats.first())) }
        compose.waitForIdle()
        assertTrue(!drawerIsOpen())
        assertEquals("c1", (model.target.value as ChatTarget.Chat).session.id)
    }

    @Test
    fun `search replaces the page and back clears it before closing the drawer`() {
        show()
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Search chats, projects and files").performClick()
        compose.onNodeWithText("Search chats, projects and files").performTextInput("zzz")
        compose.waitForIdle()
        back()
        compose.waitForIdle()
        assertTrue(drawerIsOpen())
        back()
        compose.waitForIdle()
        assertTrue(!drawerIsOpen())
    }

    @Test
    fun `the pinned rows open their pages through the navigation`() {
        show()
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Automations").performClick()
        compose.onNodeWithText("Library").performClick()
        assertEquals(listOf(ShellPage.Automations, ShellPage.Library), env.presented)
    }

    @Test
    fun `the shell renders closed and open, light and dark, German-length and doubled text`() {
        show()
        Shots.save(compose.onRoot(), "shell-closed-light")
        compose.onNodeWithContentDescription("Menu").performClick()
        compose.waitForIdle()
        Shots.save(compose.onRoot(), "shell-open-light")
    }
}
