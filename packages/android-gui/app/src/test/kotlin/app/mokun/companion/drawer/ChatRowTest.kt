package app.mokun.companion.drawer

import androidx.compose.foundation.background
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onNodeWithContentDescription
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.chats.ChatRowAction
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
@OptIn(ExperimentalTestApi::class)
class ChatRowTest {
    @get:Rule
    val compose = createComposeRule()

    private class Recorder : ChatRowCallbacks {
        val opened = mutableListOf<String>()
        val performed = mutableListOf<Pair<ChatRowAction, String>>()

        override fun open(session: SessionSummary) {
            opened += session.id
        }

        override fun perform(action: ChatRowAction, session: SessionSummary) {
            performed += action to session.id
        }
    }

    private val chat = SessionSummary(id = "c1", title = "Trip plan", updatedAt = System.currentTimeMillis() - 3_600_000.0)

    @Test
    fun `a tap opens the chat and a long press offers the row's actions`() {
        val rec = Recorder()
        compose.setContent { ThemedForTest { ChatRowView(chat, current = false, activity = null, callbacks = rec) } }
        compose.onNodeWithText("Trip plan", useUnmergedTree = true).performClick()
        assertEquals(listOf("c1"), rec.opened)
        compose.onNodeWithText("Trip plan", useUnmergedTree = true).performTouchInput { longClick() }
        compose.onNodeWithText("Rename").assertIsDisplayed()
        compose.onNodeWithText("Pin").assertIsDisplayed()
        compose.onNodeWithText("Archive").performClick()
        assertEquals(listOf(ChatRowAction.Archive to "c1"), rec.performed)
    }

    @Test
    fun `a code chat has no menu and says nothing it cannot do`() {
        val rec = Recorder()
        val code = chat.copy(kind = "code", projectId = "r1")
        compose.setContent { ThemedForTest { ChatRowView(code, current = false, activity = null, callbacks = rec, showsOrigin = true) } }
        compose.onNodeWithText("Trip plan", useUnmergedTree = true).performTouchInput { longClick() }
        compose.onAllNodesWithTextCount("Archive").let { assertEquals(0, it) }
    }

    @Test
    fun `delete asks first and only the confirmation deletes`() {
        val deleted = mutableListOf<String>()
        compose.setContent {
            ThemedForTest { RowDialogs(RowDialog.Delete(chat), onDismiss = {}, onRename = { _, _ -> }, onDelete = { deleted += it.id }) }
        }
        compose.onNodeWithText("Delete chat?").assertIsDisplayed()
        assertEquals(emptyList(), deleted)
        compose.onNode(hasText("Delete") and androidx.compose.ui.test.hasClickAction()).performClick()
        assertEquals(listOf("c1"), deleted)
    }

    @Test
    fun `rows render in light, dark and at twice the font size`() {
        val rows = listOf(chat, chat.copy(id = "c2", title = "A rather long title that has to give way before the age on its right", pinnedAt = 1.0))
        var look by androidx.compose.runtime.mutableStateOf(Triple("light", false, 1f))
        compose.setContent {
            ThemedForTest(look.second, look.third) {
                androidx.compose.foundation.layout.Column(androidx.compose.ui.Modifier.background(app.mokun.design.theme.MokunTheme.colors.sidebarBackground)) {
                    rows.forEach { ChatRowView(it, current = it.id == "c1", activity = null, callbacks = Recorder()) }
                }
            }
        }
        listOf(Triple("light", false, 1f), Triple("dark", true, 1f), Triple("light-200", false, 2f)).forEach { next ->
            look = next
            compose.waitForIdle()
            Shots.save(compose.onRoot(), "rows-${next.first}")
        }
    }

    private fun androidx.compose.ui.test.junit4.ComposeContentTestRule.onAllNodesWithTextCount(text: String): Int =
        onAllNodes(hasText(text)).fetchSemanticsNodes().size
}
