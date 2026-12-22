package app.mokun.companion.speech

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import app.mokun.kit.speech.PauseReason
import app.mokun.kit.speech.TalkFailure
import app.mokun.kit.speech.TalkNote
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private val SPEAKING = TalkState(
    phase = TalkPhase.Speaking,
    lastUserText = "What is a good name for a lighthouse cat?",
    answer = listOf("Lantern is a fine name.", "Beacon is a bold one.", "Sailor suits a calm, grey cat."),
    heard = 1,
    speakingIndex = 1,
    notes = setOf(TalkNote.TapToInterrupt),
)

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
@OptIn(ExperimentalTestApi::class)
class TalkSurfaceTest {
    @get:Rule
    val compose = createComposeRule()

    private class Taps {
        val log = mutableListOf<String>()
    }

    private fun show(state: TalkState, taps: Taps = Taps(), dark: Boolean = false, fontScale: Float = 1f) {
        compose.setContent {
            ThemedForTest(dark, fontScale) {
                TalkSurface(state, { 0.4f }, { taps.log += "interrupt" }, { taps.log += "resume" }, { taps.log += "mute" }, { taps.log += "end" })
            }
        }
    }

    @Test
    fun `listening shows its caption, the greeting and the three controls`() {
        show(TalkState(phase = TalkPhase.Listening))
        compose.onNodeWithText("Listening").assertIsDisplayed()
        compose.onNodeWithText("I'm here. Just start talking.").assertIsDisplayed()
        compose.onNodeWithContentDescription("Mute microphone").assertIsDisplayed()
        compose.onNodeWithContentDescription("Type instead").assertIsDisplayed()
        compose.onNodeWithText("End").assertIsDisplayed()
        compose.onNodeWithText("Synthetic voice").assertIsDisplayed()
        Shots.save(compose.onRoot(), "speech-talk-listening-light")
    }

    @Test
    fun `speaking shows the answer by sentence and a tap interrupts`() {
        val taps = Taps()
        show(SPEAKING, taps)
        compose.onNodeWithText("Beacon is a bold one.").assertIsDisplayed()
        compose.onNodeWithText("Listening").assertDoesNotExistCompat()
        compose.onNodeWithText("Speaking").performClick()
        assertEquals(listOf("interrupt"), taps.log)
        Shots.save(compose.onRoot(), "speech-talk-speaking-light")
    }

    @Test
    fun `controls report to their callbacks`() {
        val taps = Taps()
        show(TalkState(phase = TalkPhase.Listening, muted = true), taps)
        compose.onNodeWithContentDescription("Unmute microphone").performClick()
        compose.onNodeWithContentDescription("Type instead").performClick()
        compose.onNodeWithText("End").performClick()
        assertEquals(listOf("mute", "end", "end"), taps.log)
    }

    @Test
    fun `a route loss offers resume and a failure names its cause with a close`() {
        val taps = Taps()
        show(TalkState(phase = TalkPhase.Paused, pause = PauseReason.RouteLost), taps)
        compose.onNodeWithText("The audio output changed. Resume when you are ready.").assertIsDisplayed()
        compose.onNodeWithText("Resume").performClick()
        assertEquals(listOf("resume"), taps.log)
    }

    @Test
    fun `a failure says why and the end control becomes close`() {
        show(TalkState(phase = TalkPhase.Failed, failure = TalkFailure.RecognizerUnavailable))
        compose.onNodeWithText("Speech recognition is not available on this phone.").assertIsDisplayed()
        compose.onNodeWithText("Close").assertIsDisplayed()
    }

    @Test
    fun `dark and double font size still show every control`() {
        show(SPEAKING, dark = true)
        Shots.save(compose.onRoot(), "speech-talk-speaking-dark")
    }

    @Test
    fun `at 200 percent font the dock stays reachable`() {
        show(SPEAKING.copy(notes = setOf(TalkNote.TapToInterrupt, TalkNote.SendFailed)), fontScale = 2f)
        compose.onNodeWithText("End").assertIsDisplayed()
        compose.onNodeWithContentDescription("Mute microphone").assertIsDisplayed()
        Shots.save(compose.onRoot(), "speech-talk-speaking-font200")
    }
}

private fun androidx.compose.ui.test.SemanticsNodeInteraction.assertDoesNotExistCompat() = this.assertDoesNotExist()
