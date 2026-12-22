package app.mokun.companion.speech

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.kit.speech.DictationPhase
import app.mokun.kit.speech.DictationState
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
class DictationButtonTest {
    @get:Rule
    val compose = createComposeRule()

    private var toggles = 0

    private fun show(state: DictationState) {
        val ui = DictationUi(state, toggle = { toggles++ }, cancel = {}, download = { false }, openSettings = {})
        compose.setContent {
            ThemedForTest { Box(Modifier.background(MokunTheme.colors.windowBackground).padding(Space.s16)) { DictationButton(ui) } }
        }
    }

    @Test
    fun `at rest the button offers to dictate`() {
        show(DictationState())
        compose.onNodeWithContentDescription("Dictate").performClick()
        assertEquals(1, toggles)
        Shots.save(compose.onRoot(), "dictation-idle")
    }

    @Test
    fun `while it listens the same button stops dictation`() {
        show(DictationState(phase = DictationPhase.Listening))
        compose.onNodeWithContentDescription("Stop dictation").performClick()
        assertEquals(1, toggles)
        Shots.save(compose.onRoot(), "dictation-listening")
    }
}
