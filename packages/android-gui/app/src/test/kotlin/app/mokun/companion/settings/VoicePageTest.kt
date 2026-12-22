package app.mokun.companion.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import app.mokun.kit.speech.SpeechTerms
import app.mokun.kit.speech.SpeechVoice
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private val VOICES = listOf(
    SpeechVoice("supertonic:F1", "supertonic", 0, "F1", "female", listOf("en", "de", "fr", "es")),
    SpeechVoice("supertonic:M1", "supertonic", 5, "M1", "male", listOf("en", "de", "fr", "es")),
    SpeechVoice("kokoro-zh:0", "kokoro-zh", 0, "af_maple", "female", listOf("en")),
)
private val TERMS = SpeechTerms(2, true, "Terms for the speech models", "These speech models are used under their licences.\n- Do not imitate a real person.\n- Say that the voice is synthetic.")
private val READY = VoiceUi(
    VoiceLoad.Ready, VOICES, "supertonic:M1", 1.2, listOf(0.8, 1.0, 1.2, 1.5), diskBytes = 154_000_000L, terms = TERMS,
)
private val DICTATION = VoiceFacts(true, listOf("English", "German"))

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class VoicePageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val voices = mutableListOf<String?>()
    private val speeds = mutableListOf<Double>()
    private var removed = 0

    private fun show(ui: VoiceUi = READY, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        SliceFrame(dark, fontScale) { VoiceContent(ui, DICTATION, { voices += it }, { speeds += it }, { removed++ }) }
    }

    @Test
    fun `the page shows the stored voice and pace, the downloaded voices and the terms`() {
        show()
        compose.onNodeWithText("Voice for answers").assertIsDisplayed()
        compose.onNodeWithText("M1 · Multilingual").assertIsDisplayed()
        compose.onNodeWithText("1.2×").assertIsDisplayed()
        compose.onNodeWithTag("SettingsVoiceDownloaded").assertIsDisplayed()
        compose.onNodeWithText("Terms for bundled models").assertIsDisplayed()
        compose.onNodeWithText("Dictation").assertIsDisplayed()
        Shots.save(compose.onRoot(), "voice-page-light")
    }

    @Test
    fun `a voice and a pace are saved as chosen, automatic clears the voice`() {
        show()
        compose.onNodeWithTag("SettingsVoiceChoice").performClick()
        compose.onNodeWithText("Automatic").performClick()
        compose.onNodeWithTag("SettingsVoiceSpeed").performClick()
        compose.onNodeWithText("1.5×").performClick()
        assertEquals(listOf<String?>(null), voices)
        assertEquals(listOf(1.5), speeds)
    }

    @Test
    fun `removing the voices asks first and only a yes removes`() {
        show()
        compose.onNodeWithTag("SettingsVoiceRemove").performClick()
        compose.onNodeWithText("Remove the downloaded voices?").assertIsDisplayed()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals(0, removed)
        compose.onNodeWithTag("SettingsVoiceRemove").performClick()
        compose.onNode(hasText("Remove").and(hasClickAction()).and(hasAnyAncestor(isDialog()))).performClick()
        assertEquals(1, removed)
    }

    @Test
    fun `the terms open in the computer's own words`() {
        show()
        compose.onNodeWithTag("SettingsVoiceTerms").performClick()
        compose.onNodeWithText("Terms for the speech models").assertIsDisplayed()
        Shots.save(compose.onRoot(), "voice-terms-light")
    }

    @Test
    fun `nothing downloaded hides the storage row, no answer says so`() {
        show(VoiceUi(VoiceLoad.Failed))
        compose.onNodeWithText("The voices could not be loaded.").assertIsDisplayed()
        compose.onNodeWithTag("SettingsVoiceDownloaded").assertDoesNotExist()
    }

    @Test
    fun `the page in dark, at 200 percent and in German`() {
        show(dark = true)
        Shots.save(compose.onRoot(), "voice-page-dark")
    }

    @Test
    fun `the page at 200 percent of the font`() {
        show(fontScale = 2f)
        Shots.save(compose.onRoot(), "voice-page-font200")
    }

    @Test
    fun `the page in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show()
        compose.onNodeWithText("Stimme für Antworten").assertIsDisplayed()
        compose.onNodeWithText("Bedingungen für mitgelieferte Modelle").assertIsDisplayed()
        Shots.save(compose.onRoot(), "voice-page-de")
    }
}
