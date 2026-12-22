package app.mokun.companion.chat.asks

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import app.mokun.kit.asks.UserInputMove
import app.mokun.kit.asks.UserInputSubmission
import kotlinx.serialization.json.put
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = android.app.Application::class)
class AsksUiTest {
    @get:Rule
    val compose = createComposeRule()

    private val decisions = mutableListOf<ApprovalDecision>()

    private fun card(
        raw: kotlinx.serialization.json.JsonObject,
        connected: Boolean = true,
        dark: Boolean = false,
        scale: Float = 1f,
        busy: Boolean = false,
    ) {
        decisions.clear()
        val ask = requireNotNull(PermissionAsk.of(raw))
        compose.setContent {
            ThemedForTest(dark, scale) {
                Box(Modifier.padding(16.dp).fillMaxWidth()) { ApprovalCard(ask, busy, connected, HostKind.Mac, { decisions += it }) }
            }
        }
    }

    @Test
    fun `the whole command is on the card above the buttons and nothing is the default`() {
        card(permission(command = "git push --force origin main && echo done"))
        compose.onNodeWithText("git push --force origin main && echo done").assertIsDisplayed()
        val command = compose.onNodeWithText("git push --force origin main && echo done").getUnclippedBoundsInRoot()
        val allow = compose.onNodeWithText("Allow").getUnclippedBoundsInRoot()
        assertTrue("the command is read before the button", command.bottom <= allow.top)
        assertTrue(decisions.isEmpty())
        compose.onNodeWithText("Allow").performClick()
        assertEquals(listOf<ApprovalDecision>(ApprovalDecision.AllowOnce), decisions)
        Shots.save(compose.onRoot(), "asks-approval-light")
    }

    @Test
    fun `deny sends a denial`() {
        card(permission())
        compose.onNodeWithText("Deny").performClick()
        assertEquals(listOf<ApprovalDecision>(ApprovalDecision.Deny), decisions)
    }

    @Test
    fun `a flagged command says why and that it will not be remembered`() {
        card(permission(level = "destructive", warning = "This deletes files in your project."), dark = true)
        compose.onNodeWithText("This deletes files in your project.").assertIsDisplayed()
        compose.onNodeWithText("This cannot be remembered — you will be asked every time.").assertIsDisplayed()
        Shots.save(compose.onRoot(), "asks-approval-flagged-dark")
    }

    @Test
    fun `a secret write has no allow button at all`() {
        card(permission(level = "secret_write", warning = "Writes an API key."))
        compose.onNodeWithText("Mokun will not run this.").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithText("Allow").fetchSemanticsNodes().size)
        compose.onNodeWithText("Close").performClick()
        assertEquals(listOf<ApprovalDecision>(ApprovalDecision.Deny), decisions)
    }

    @Test
    fun `a request of a kind this phone does not know is shown as such and cannot be allowed`() {
        card(permission(level = "telepathy"))
        compose.onNodeWithText("Request not recognized").assertIsDisplayed()
        assertEquals(0, compose.onAllNodesWithText("Allow").fetchSemanticsNodes().size)
        assertEquals(0, compose.onAllNodesWithText("Always").fetchSemanticsNodes().size)
        compose.onNodeWithText("Close").assertIsDisplayed()
    }

    @Test
    fun `a dry run asks to skip or to run for real`() {
        card(permission(dry = true))
        compose.onNodeWithText("Skip").assertIsDisplayed()
        compose.onNodeWithText("Run for real").performClick()
        assertEquals(listOf<ApprovalDecision>(ApprovalDecision.AllowOnce), decisions)
    }

    @Test
    fun `one remembered scope is a button`() {
        card(permission(options = listOf(option("a", "rule", "git"))))
        compose.onNodeWithText("Always").performClick()
        assertEquals(1, decisions.size)
        assertTrue((decisions[0] as ApprovalDecision.Allow).option.id == "a")
    }

    @Test
    fun `several remembered scopes are a menu`() {
        card(permission(options = listOf(option("a", "prefix", "git", "git"), option("b", "prefix", "npm", "npm"))))
        compose.onNodeWithContentDescription("Remember this answer").performClick()
        compose.onNodeWithText("Always npm").performClick()
        assertEquals("b", (decisions.single() as ApprovalDecision.Allow).option.id)
    }

    @Test
    fun `without a connection the card says so and allow cannot be pressed`() {
        card(permission(), connected = false)
        compose.onNodeWithText("No connection to your Mac. You can answer once it is back.").assertIsDisplayed()
        compose.onNodeWithText("Allow").assertIsNotEnabled()
        compose.onNodeWithText("Deny").assertIsEnabled()
    }

    @Test
    fun `the card holds at twice the font size`() {
        card(permission(command = "ls -la /very/long/path/that/goes/on/and/on/and/on"), scale = 2f)
        compose.onNodeWithText("Allow").assertIsDisplayed()
        compose.onNodeWithText("Deny").assertIsDisplayed()
        Shots.save(compose.onRoot(), "asks-approval-200")
    }

    @Test
    @Config(qualifiers = "de-w411dp-h891dp-xxhdpi")
    fun `the card reads in german`() {
        card(permission(options = listOf(option("a", "rule", "git"), option("b", "rule", "npm"))))
        compose.onNodeWithText("Ablehnen").assertIsDisplayed()
        compose.onNodeWithText("Erlauben").assertIsDisplayed()
        Shots.save(compose.onRoot(), "asks-approval-de")
    }

    private fun input(raw: kotlinx.serialization.json.JsonObject, busy: Boolean = false, dark: Boolean = false, scale: Float = 1f): MutableList<Pair<UserInputSubmission?, UserInputMove?>> {
        val sent = mutableListOf<Pair<UserInputSubmission?, UserInputMove?>>()
        val request = requireNotNull(PendingInput.of(raw))
        compose.setContent {
            ThemedForTest(dark, scale) {
                UserInputContent(request, busy, null, HostKind.Mac, UserInputActions({ s, m -> sent += s to m }, { sent += null to null }, { sent += null to UserInputMove.SUBMIT }))
            }
        }
        return sent
    }

    private fun question(vararg extra: Pair<String, Any>): kotlinx.serialization.json.JsonObject = kotlinx.serialization.json.buildJsonObject {
        put("id", "q1")
        put("question", "Which framework?")
        extra.forEach { (k, v) ->
            when (v) {
                is Boolean -> put(k, v)
                is Int -> put(k, v)
                is String -> put(k, v)
                is kotlinx.serialization.json.JsonElement -> put(k, v)
            }
        }
    }

    private fun options(vararg labels: String) = kotlinx.serialization.json.buildJsonArray {
        labels.forEachIndexed { i, label -> add(kotlinx.serialization.json.buildJsonObject { put("id", "o$i"); put("label", label); put("description", "about $label") }) }
    }

    @Test
    fun `a single choice answers on one tap`() {
        val sent = input(question("options" to options("Compose", "Views")))
        compose.onNodeWithText("Which framework?").assertIsDisplayed()
        compose.onNodeWithText("Views").performClick()
        assertEquals(listOf<Pair<UserInputSubmission?, UserInputMove?>>(UserInputSubmission("Views", optionId = "o1") to null), sent)
        Shots.save(compose.onRoot(), "asks-question-choice")
    }

    @Test
    fun `a multiple choice is ticked and sent with its button`() {
        val sent = input(question("options" to options("A", "B", "C"), "multiSelect" to true, "allowFreeform" to true))
        compose.onNodeWithContentDescription("Send answer").assertIsNotEnabled()
        compose.onNodeWithText("A").performClick()
        compose.onNodeWithText("C").performClick()
        compose.onNodeWithContentDescription("Send answer").assertIsEnabled()
        compose.onNodeWithContentDescription("Send answer").performClick()
        assertEquals(1, sent.size)
        assertEquals(listOf("o0", "o2"), sent[0].first?.optionIds)
        assertEquals("A, C", sent[0].first?.answer)
    }

    @Test
    fun `a text question sends what was typed and nothing while it is blank`() {
        val sent = input(question("kind" to "text"))
        compose.onNodeWithContentDescription("Send answer").assertIsNotEnabled()
        compose.onNodeWithText("Type your answer…").performTextInput("my words")
        compose.onNodeWithContentDescription("Send answer").performClick()
        assertEquals("my words", sent.single().first?.answer)
    }

    @Test
    fun `a walked questionnaire shows its place, a pick moves on and the last step sends all`() {
        val first = input(question("options" to options("X", "Y"), "stepIndex" to 0, "stepCount" to 3))
        compose.onNodeWithText("1/3").assertIsDisplayed()
        compose.onNodeWithText("X").performClick()
        assertEquals(UserInputMove.NEXT, first.single().second)
    }

    @Test
    fun `on the last step a pick is kept until send and send ends the walk`() {
        val sent = input(question("options" to options("X", "Y"), "stepIndex" to 2, "stepCount" to 3))
        compose.onNodeWithText("3/3").assertIsDisplayed()
        compose.onNodeWithText("Send").assertIsNotEnabled()
        compose.onNodeWithText("Y").performClick()
        assertTrue(sent.isEmpty())
        compose.onNodeWithText("Send").performClick()
        assertEquals(UserInputMove.SUBMIT, sent.single().second)
        assertEquals("o1", sent.single().first?.optionId)
    }

    @Test
    fun `cancel and back are answers of their own`() {
        val sent = input(question("options" to options("X"), "stepIndex" to 1, "stepCount" to 3))
        compose.onNodeWithContentDescription("Previous question").performClick()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals(listOf<Pair<UserInputSubmission?, UserInputMove?>>(null to null, null to UserInputMove.SUBMIT), sent)
    }

    @Test
    fun `while an answer is on its way nothing can be sent twice`() {
        val sent = input(question("options" to options("X", "Y")), busy = true)
        compose.onNodeWithText("Y").performClick()
        compose.onNodeWithText("Cancel").assertIsNotEnabled()
        assertTrue(sent.isEmpty())
    }

    @Test
    fun `a kind without a native picker says how to type the answer`() {
        input(question("kind" to "treeSelect"))
        compose.onNodeWithText("Tree pickers are not available in this build — type the selected value.").assertIsDisplayed()
    }

    @Test
    fun `the question sheet holds in the dark at twice the font size`() {
        input(question("options" to options("Compose", "Views", "Something with a rather long name that wraps"), "multiSelect" to true, "allowFreeform" to true), dark = true, scale = 2f)
        compose.onNodeWithText("Which framework?").assertIsDisplayed()
        Shots.save(compose.onRoot(), "asks-question-dark-200")
    }

    @Test
    fun `plan approval approves in one tap and asks for changes only with words`() {
        val log = mutableListOf<String>()
        compose.setContent {
            ThemedForTest { PlanApprovalCard(false, null, HostKind.Mac, { log += "approve" }, { log += "changes:$it" }) }
        }
        compose.onNodeWithText("Request changes").performClick()
        compose.onAllNodesWithText("Request changes")[0].assertIsNotEnabled()
        compose.onNodeWithText("What should change in the plan?").performTextInput("shorter please")
        compose.onNodeWithText("Request changes").assertIsEnabled()
        compose.onNodeWithText("Request changes").performClick()
        compose.onNodeWithText("Approve plan").performClick()
        assertEquals(listOf("changes:shorter please", "approve"), log)
        Shots.save(compose.onRoot(), "asks-plan")
    }

    @Test
    fun `the pane shows the notice line and nothing else when no ask is open`() {
        compose.setContent {
            ThemedForTest {
                AsksContent(
                    AsksUi(notice = AsksNotice.AnsweredElsewhere),
                    onDecide = {},
                    onDismissNotice = {},
                    input = UserInputActions({ _, _ -> }, {}, {}),
                )
            }
        }
        compose.onNodeWithText("Already answered on your Mac.").assertIsDisplayed()
        compose.onNodeWithText("Already answered on your Mac.").assertTextContains("Mac", substring = true)
    }
}
