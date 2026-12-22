package app.mokun.companion.settings

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import kotlin.test.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class SettingsScreenTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val ui = SettingsUi("Studio Mac", LinkStatus.Connected, AppPrefs(), "1.0", 7, hasNotices = true)
    private var computers = 0
    private var picked: Appearance? = null
    private var haptics: Boolean? = null
    private var textSizes = 0
    private var voices = 0

    private fun show(dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        SliceFrame(dark, fontScale) {
            SettingsContent(ui, { picked = it }, { haptics = it }, { computers++ }, { textSizes++ }, { voices++ }, { "Library one 1.0 - Apache-2.0" })
        }
    }

    @Test
    fun `settings in light`() {
        show()
        compose.onNodeWithText("Studio Mac").assertIsDisplayed()
        Shots.save(compose.onRoot(), "p7-settings-light")
    }

    @Test
    fun `settings in dark`() {
        show(dark = true)
        Shots.save(compose.onRoot(), "p7-settings-dark")
    }

    @Test
    fun `settings at 200 percent`() {
        show(fontScale = 2f)
        Shots.save(compose.onRoot(), "p7-settings-font200")
    }

    @Test
    fun `settings in German`() {
        RuntimeEnvironment.setQualifiers("+de")
        show()
        Shots.save(compose.onRoot(), "p7-settings-de")
    }

    @Test
    fun `the computer row leads to the computers`() {
        show()
        compose.onNodeWithText("Studio Mac").performClick()
        assertEquals(1, computers)
        compose.onNodeWithText("Connected").assertIsDisplayed()
    }

    @Test
    fun `appearance is one row that opens its choices in a menu`() {
        show()
        compose.onNodeWithTag("SettingsAppearance").performClick()
        compose.onNodeWithText("Dark").performClick()
        assertEquals(Appearance.Dark, picked)
    }

    @Test
    fun `text size shows its value and opens its own page, voice does too`() {
        show()
        compose.onNodeWithText("17 pt").assertIsDisplayed()
        compose.onNodeWithTag("SettingsTextSizeRow").performClick()
        compose.onNodeWithTag("SettingsVoiceRow").performClick()
        assertEquals(1, textSizes)
        assertEquals(1, voices)
    }

    @Test
    fun `the haptics row is a switch over the whole row`() {
        show()
        compose.onNodeWithTag("SettingsHaptics").performClick()
        assertEquals(false, haptics)
    }

    @Test
    fun `licenses open as text`() {
        show()
        compose.onNodeWithTag("SettingsLicenses").performClick()
        compose.onNodeWithText("Library one 1.0 - Apache-2.0").assertIsDisplayed()
    }

    @Test
    fun `the text size page keeps the slider and its sample`() {
        compose.setContent { SliceFrame(false, 1f) { TextSizePage(19, { }) } }
        compose.onNodeWithTag("SettingsTextSize").assertIsDisplayed()
        compose.onNodeWithText("19 pt").assertIsDisplayed()
        Shots.save(compose.onRoot(), "p7-settings-textsize")
    }
}
