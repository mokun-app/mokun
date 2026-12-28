package app.mokun.companion.chat.asks

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A small phone: the answers have to fit under even a very long change. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-xhdpi", application = android.app.Application::class)
class AsksDiffUiTest {
    @get:Rule
    val compose = createComposeRule()

    private val preview = "workspace_edit: notes/pantry.txt"

    private val longDiff = "--- notes/pantry.txt\n+++ notes/pantry.txt\n@@ -1,200 +1,200 @@\n" +
        (1..200).joinToString("\n") { "-shelf $it: two jars of plum jam, labelled and dated by hand\n+shelf $it: three jars of plum jam" }

    private fun card(diff: String?, dark: Boolean = false, scale: Float = 1f) {
        val base = permission(command = preview, diff = diff, options = listOf(option("a", "rule", "edits")))
        val worded = JsonObject(base.getValue("presentation").jsonObject + mapOf("title" to JsonPrimitive("Approval required"), "subtitle" to JsonPrimitive("Editing file")))
        val ask = requireNotNull(PermissionAsk.of(JsonObject(base + mapOf("toolName" to JsonPrimitive("workspace_edit"), "presentation" to worded))))
        compose.setContent {
            ThemedForTest(dark, scale) {
                Box(Modifier.padding(16.dp).fillMaxWidth()) { ApprovalCard(ask, false, true, HostKind.Mac, {}) }
            }
        }
    }

    private fun answersShow() {
        compose.onNodeWithText("Deny").assertIsDisplayed()
        compose.onNodeWithText("Allow").assertIsDisplayed()
    }

    private fun count(text: String) = compose.onAllNodesWithText(text).fetchSemanticsNodes().size

    private fun short(dark: Boolean, name: String) {
        card("$PANTRY_DIFF\n\n$SHOPPING_DIFF", dark)
        assertEquals(0, count(preview))
        assertEquals(1, count("notes/pantry.txt"))
        assertEquals(1, count("notes/shopping.txt"))
        assertEquals(1, count("−1"))
        answersShow()
        Shots.save(compose.onRoot(), name)
    }

    private fun long(dark: Boolean, name: String) {
        card(longDiff, dark)
        assertEquals(1, count("+200"))
        answersShow()
        Shots.save(compose.onRoot(), name)
    }

    private fun none(dark: Boolean, name: String) {
        card(null, dark)
        assertEquals(1, count(preview))
        assertEquals(0, compose.onAllNodesWithTag("ApprovalDiff").fetchSemanticsNodes().size)
        answersShow()
        Shots.save(compose.onRoot(), name)
    }

    @Test
    fun `a short change shows each file once and no preview, light`() = short(false, "asks-diff-short-light")

    @Test
    fun `a short change shows each file once and no preview, dark`() = short(true, "asks-diff-short-dark")

    @Test
    fun `a very long change leaves the answers on screen, light`() = long(false, "asks-diff-long-light")

    @Test
    fun `a very long change leaves the answers on screen, dark`() = long(true, "asks-diff-long-dark")

    @Test
    fun `without a change the card shows its preview, light`() = none(false, "asks-diff-none-light")

    @Test
    fun `without a change the card shows its preview, dark`() = none(true, "asks-diff-none-dark")

    @Test
    fun `a long change at twice the font size still shows the answers`() {
        card(longDiff, scale = 2f)
        answersShow()
        Shots.save(compose.onRoot(), "asks-diff-long-200")
    }

    @Test
    @Config(qualifiers = "w640dp-h360dp-land-xhdpi")
    fun `a long change in landscape still shows the answers`() {
        card(longDiff)
        answersShow()
        Shots.save(compose.onRoot(), "asks-diff-long-landscape")
    }
}
