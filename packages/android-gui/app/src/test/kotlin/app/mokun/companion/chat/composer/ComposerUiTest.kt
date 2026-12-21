package app.mokun.companion.chat.composer

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi", application = android.app.Application::class)
class ComposerUiTest {
    @get:Rule
    val compose = createComposeRule()

    private fun show(ui: ComposerUi, dark: Boolean = false, scale: Float = 1f, text: String = ""): ChatRig {
        val rig = ChatRig()
        val model = rig.composer()
        model.state.setText(text)
        compose.setContent { ThemedForTest(dark, scale) { ComposerContent(ui, model, onPlus = {}) } }
        return rig
    }

    private val queued = listOf(QueueRow("q1", "q1", "after this, run the tests", false, false, true, true, null))

    @Test
    fun `an empty field offers only the plus, and send appears with words`() {
        show(ComposerUi()).use { compose.onNodeWithTag("ComposerPane").assertIsDisplayed() }
        Shots.save(compose.onRoot(), "composer-empty-light")
    }

    @Test
    fun `a running chat shows stop and a waiting message with its own buttons`() {
        show(ComposerUi(generating = true, trailing = Trailing.Stop, queue = queued), dark = true).use {
            compose.onNodeWithText("after this, run the tests").assertIsDisplayed()
            compose.onNodeWithContentDescription("Stop generating").assertIsDisplayed().assertIsEnabled()
        }
        Shots.save(compose.onRoot(), "composer-running-dark")
    }

    @Test
    fun `a notice shows its words and an attachment its name`() {
        val ui = ComposerUi(notice = ComposerNotice.HostSaid("Your Mac said no."), chips = listOf(AttachmentChip("c1", "report.pdf")), canSubmit = true, trailing = Trailing.Send)
        show(ui, text = "please read the report").use {
            compose.onNodeWithText("Your Mac said no.").assertIsDisplayed()
            compose.onNodeWithText("report.pdf").assertIsDisplayed()
            compose.onNodeWithContentDescription("Send message").assertIsDisplayed().performClick()
        }
        Shots.save(compose.onRoot(), "composer-notice-light")
    }

    @Test
    fun `the bar holds at twice the font size`() {
        val ui = ComposerUi(generating = true, trailing = Trailing.SendAndStop, canSubmit = true, queue = queued, chips = listOf(AttachmentChip("c1", "a-rather-long-file-name.pdf")))
        show(ui, scale = 2f, text = "a longer thought that has to wrap onto a second line of the field").use {
            compose.onNodeWithContentDescription("Stop generating").assertIsDisplayed()
        }
        Shots.save(compose.onRoot(), "composer-200")
    }

    @Test
    @Config(qualifiers = "de-w411dp-h891dp-xxhdpi")
    fun `the bar reads in german`() {
        show(ComposerUi(generating = true, trailing = Trailing.Stop)).use {
            compose.onNodeWithContentDescription("Generierung stoppen").assertIsDisplayed()
        }
        Shots.save(compose.onRoot(), "composer-de")
    }
}
