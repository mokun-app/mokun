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
import app.mokun.kit.speech.DictationProblem
import app.mokun.kit.speech.DictationState
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "de-w411dp-h891dp-xxhdpi")
@OptIn(ExperimentalTestApi::class)
class SpeechGermanTest {
    @get:Rule
    val compose = createComposeRule()

    @Test
    fun `talk mode speaks German`() {
        compose.setContent {
            ThemedForTest { TalkSurface(TalkState(phase = TalkPhase.Listening), { 0.2f }, {}, {}, {}, {}) }
        }
        compose.onNodeWithText("Hört zu").assertIsDisplayed()
        compose.onNodeWithContentDescription("Mikrofon stummschalten").assertIsDisplayed()
        Shots.save(compose.onRoot(), "speech-talk-listening-de")
    }

    @Test
    fun `dictation button and notice speak German and act`() {
        val log = mutableListOf<String>()
        var state = DictationState(problem = DictationProblem.LanguageMissing("de-DE"))
        compose.setContent {
            ThemedForTest {
                val ui = DictationUi(state, { log += "toggle" }, { log += "cancel" }, { log += "download"; true }, { log += "settings" })
                androidx.compose.foundation.layout.Column {
                    DictationButton(ui)
                    DictationNotice(ui)
                }
            }
        }
        compose.onNodeWithContentDescription("Diktieren").performClick()
        compose.onNodeWithText("Herunterladen").performClick()
        assertEquals(listOf("toggle", "download"), log)
        Shots.save(compose.onRoot(), "speech-dictation-notice-de")
    }
}
