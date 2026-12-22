package app.mokun.companion.chat.rail

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.client.wire.Wire
import app.mokun.companion.browser.BrowserTarget
import app.mokun.companion.support.ThemedForTest
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = android.app.Application::class)
class BrowserCardLineTest {
    @get:Rule
    val compose = createComposeRule()

    private fun card(show: String) = BrowserFacts.card(
        Wire.json.decodeFromString(
            TurnStepSnapshot.serializer(),
            """{"id":"s1","kind":"tool","phase":"completed","title":"Browser","browser":{"card":{"phase":"completed","title":"localhost:5173","count":2,
            "steps":[{"stepId":"s1","label":"Opened the page","phase":"completed"},{"stepId":"s2","label":"Clicked Save","phase":"completed"}]$show}}}""",
        ),
    )!!

    @Test
    fun `the card names its page and what was done, and goes to its tab`() {
        var target: BrowserTarget? = null
        compose.setContent { ThemedForTest { BrowserCardLine(card(""","show":{"url":"http://localhost:5173/","tabId":"t2"}""")) { target = it } } }
        compose.onNodeWithText("localhost:5173").assertIsDisplayed()
        compose.onNodeWithText("Opened the page · Clicked Save").assertIsDisplayed()
        compose.onNodeWithText("Show in the browser pane").performClick()
        assertEquals(BrowserTarget(tabId = "t2"), target)
    }

    @Test
    fun `a card without a page offers none`() {
        compose.setContent { ThemedForTest { BrowserCardLine(card("")) {} } }
        compose.onNodeWithText("Show in the browser pane").assertDoesNotExist()
    }
}
