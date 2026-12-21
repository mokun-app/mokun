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

    private fun show(dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        SliceFrame(dark, fontScale) {
            SettingsContent(ui, { picked = it }, { }, { }, { computers++ }, { "Library one 1.0 - Apache-2.0" })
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
    fun `the computer row leads to the computers and a choice reaches the model`() {
        show()
        compose.onNodeWithText("Studio Mac").performClick()
        assertEquals(1, computers)
        compose.onNodeWithText("Dark").performClick()
        assertEquals(Appearance.Dark, picked)
    }

    @Test
    fun `licenses open as text`() {
        show()
        compose.onNodeWithTag("SettingsLicenses").performClick()
        compose.onNodeWithText("Library one 1.0 - Apache-2.0").assertIsDisplayed()
    }
}
