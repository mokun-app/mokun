package app.mokun.companion.chat.transcript

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isHeading
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeDown
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = android.app.Application::class)
@OptIn(ExperimentalTestApi::class)
class TranscriptScreenTest {
    @get:Rule
    val compose = createComposeRule()

    private fun long(n: Int) = (1..n).flatMap { listOf(TestMessage("u$it", "user", "Question $it"), TestMessage("a$it", "assistant", "Answer $it with some words in it.")) }

    private fun show(chat: TestChat, dark: Boolean = false, scale: Float = 1f, callbacks: TranscriptCallbacks = noCallbacks) {
        compose.setContent { Themed(dark, scale) { TranscriptContent(chat.model, callbacks, Modifier.fillMaxSize()) } }
    }

    @Test
    fun `a short chat shows its words and a long press offers copy and share`() {
        val shared = mutableListOf<String>()
        val chat = TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", "Sure, here is a plan.")))
        show(chat, callbacks = noCallbacks.let { TranscriptCallbacks(it.onOpenLink, it.onEdit, { text -> shared += text }, it.onOpenMail) })
        compose.onNodeWithText("Plan a trip").assertIsDisplayed()
        compose.onNodeWithText("Sure, here is a plan.").assertIsDisplayed()
        compose.onNodeWithText("Plan a trip").performTouchInput { longClick() }
        compose.onNodeWithText("Copy").assertIsDisplayed()
        compose.onNodeWithText("Share…").performClick()
        compose.waitForIdle()
        assertEquals(listOf("Plan a trip"), shared)
    }

    @Test
    fun `an answer can be reported, a question cannot`() {
        val reported = mutableListOf<String>()
        val chat = TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", "Sure, here is a plan.")))
        show(chat, callbacks = TranscriptCallbacks(onOpenLink = {}, onEdit = { _, _ -> }, onShare = {}, onReport = { reported += it.id }))
        compose.onNodeWithText("Plan a trip").performTouchInput { longClick() }
        compose.onNodeWithTag("menu-Report").assertDoesNotExist()
        compose.onNodeWithTag("menu-Copy").performClick()
        compose.onNodeWithTag("assistant-text").performTouchInput { longClick() }
        compose.onNodeWithTag("menu-Report").performClick()
        compose.waitForIdle()
        assertEquals(listOf("a1"), reported)
    }

    @Test
    fun `a screen reader stops at every part of an answer, finds its headings and gets the menu as actions`() {
        val reported = mutableListOf<String>()
        val answer = "## Packing\n\nTwo days by the lake.\n\n- Map\n- Jacket\n\n| Thing | Count |\n| --- | --- |\n| Apples | 6 |"
        val chat = TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", answer)))
        show(chat, callbacks = TranscriptCallbacks(onOpenLink = {}, onEdit = { _, _ -> }, onShare = {}, onReport = { reported += it.id }))
        compose.onNodeWithText("Packing").assert(isHeading())
        compose.onNode(hasText("Map") and hasText("•")).assertIsDisplayed()
        compose.onNode(hasText("Apples") and hasText("6")).assertIsDisplayed()
        val stop = compose.onNodeWithText("Two days by the lake.").fetchSemanticsNode()
        assertEquals(listOf("Two days by the lake."), stop.config[SemanticsProperties.Text].map { it.text })
        val report = stop.config[SemanticsActions.CustomActions].last()
        assertEquals("Report answer", report.label)
        compose.runOnIdle { report.action() }
        assertEquals(listOf("a1"), reported)
        val question = compose.onNodeWithText("Plan a trip").fetchSemanticsNode()
        assertEquals(listOf("Copy", "Share…"), question.config[SemanticsActions.CustomActions].map { it.label })
    }

    @Test
    fun `no icon glyph reaches a screen reader`() {
        show(TestChat(listOf(TestMessage("u1", "user", "Plan a trip"), TestMessage("a1", "assistant", "Sure.\n\n```kotlin\nval a = 1\n```"))))
        val glyphs = SemanticsMatcher("text with a private-use character") { node ->
            node.config.getOrElse(SemanticsProperties.Text) { emptyList() }.any { text -> text.text.any { it in '\uE000'..'\uF8FF' } }
        }
        compose.onAllNodes(glyphs).assertCountEquals(0)
    }

    @Test
    fun `scrolling up away from the newest row shows the jump button and it brings the newest back`() {
        val chat = TestChat(long(30))
        show(chat)
        compose.onNodeWithText("Answer 30 with some words in it.").assertIsDisplayed()
        compose.onNodeWithTag("JumpToLatest").assertDoesNotExistOrHidden()
        repeat(3) { compose.onNodeWithTag("TranscriptList").performTouchInput { swipeDown() } }
        compose.waitForIdle()
        compose.onNodeWithTag("JumpToLatest").assertIsDisplayed()
        compose.onNodeWithTag("JumpToLatest").performClick()
        compose.waitForIdle()
        compose.onNodeWithText("Answer 30 with some words in it.").assertIsDisplayed()
        compose.onNodeWithTag("JumpToLatest").assertDoesNotExistOrHidden()
    }

    @Test
    fun `a new message while following keeps the newest row in view`() {
        val messages = long(30)
        val chat = TestChat(messages)
        show(chat)
        chat.push(messages + TestMessage("u31", "user", "One more question") + TestMessage("a31", "assistant", "One more answer"))
        compose.waitForIdle()
        compose.onNodeWithText("One more answer").assertIsDisplayed()
    }

    @Test
    fun `a long row keeps the older one's place when the reader has scrolled away`() {
        val chat = TestChat(long(30))
        show(chat)
        repeat(3) { compose.onNodeWithTag("TranscriptList").performTouchInput { swipeDown() } }
        compose.waitForIdle()
        chat.push(long(30) + TestMessage("u31", "user", "Later question") + TestMessage("a31", "assistant", "Later answer"))
        compose.waitForIdle()
        compose.onNodeWithTag("JumpToLatest").assertIsDisplayed()
    }

    @Test
    fun `render the screens`() {
        val shots = listOf(
            "plain" to TestChat(listOf(TestMessage("u1", "user", "What is the capital of France?"), TestMessage("a1", "assistant", "The capital of France is **Paris**. It sits on the Seine."))),
            "table-code" to TestChat(listOf(TestMessage("u1", "user", "Compare the options"), TestMessage("a1", "assistant", TABLE_AND_CODE))),
            "failed" to TestChat(listOf(TestMessage("u1", "user", "Run the build")), notice = "Provider returned an error"),
        )
        var current by androidx.compose.runtime.mutableStateOf<Triple<TestChat, Boolean, Float>?>(null)
        compose.setContent {
            current?.let { (chat, dark, scale) ->
                androidx.compose.runtime.key(chat, dark, scale) {
                    Themed(dark, scale) { TranscriptContent(remember(chat) { TranscriptModel(chat.store, chat.data, "s1") }, noCallbacks, Modifier.fillMaxSize()) }
                }
            }
        }
        for ((name, chat) in shots) for ((look, dark, scale) in listOf(Triple("light", false, 1f), Triple("dark", true, 1f), Triple("big", false, 2f))) {
            current = Triple(chat, dark, scale)
            compose.waitForIdle()
            Shots.save(compose.onNodeWithTag("TranscriptPane"), "transcript-$name-$look")
        }
    }
}

private fun androidx.compose.ui.test.SemanticsNodeInteraction.assertDoesNotExistOrHidden() {
    val shown = runCatching { assertIsDisplayed() }.isSuccess
    assertEquals("the jump button is hidden", false, shown)
}
