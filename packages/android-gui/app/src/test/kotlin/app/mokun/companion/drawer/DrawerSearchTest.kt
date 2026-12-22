package app.mokun.companion.drawer

import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import app.mokun.companion.chats.SearchHit
import app.mokun.companion.chats.SearchResult
import app.mokun.companion.chats.SearchScope
import app.mokun.companion.support.ThemedForTest
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class DrawerSearchTest {
    @get:Rule
    val compose = createComposeRule()

    private fun file(chat: String) = SearchHit("artifact", "artifacts/plan.md", "plan.md", "", 0.0, projectId = null, sessionId = chat, archived = false, design = false)

    @Test
    fun `two chats that each hold a file of the same path are both listed and open their own chat`() {
        val opened = mutableListOf<String>()
        val found = SearchUi.Done(SearchResult(artifacts = listOf(file("chat-1"), file("chat-2"))), fromCopy = false)
        compose.setContent { ThemedForTest { DrawerSearchResults(found, "plan", SearchScope.All, {}, emptyList(), { opened += it.id }, {}) } }
        val rows = compose.onAllNodesWithText("plan.md")
        rows.assertCountEquals(2)
        rows.onFirst().performClick()
        rows.onLast().performClick()
        assertEquals(listOf("chat-1", "chat-2"), opened)
    }
}
