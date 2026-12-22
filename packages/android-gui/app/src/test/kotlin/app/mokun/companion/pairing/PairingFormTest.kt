package app.mokun.companion.pairing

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
import kotlin.test.assertNotNull
import kotlin.test.assertNull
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
class PairingFormTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val link = "mokun-companion://pair?url=https://192.168.1.20:8790&code=abc&fp=" + "9ef5a198a197b13d".padEnd(64, '0') + "&exp=9999999999999"
    private var different = 0
    private var scans = 0

    private fun show(form: PairingForm, dark: Boolean = false, fontScale: Float = 1f) = compose.setContent {
        SliceFrame(dark, fontScale) { FormStep(form, "My Mac", { }, { }, { different++ }, { scans++ }) }
    }

    @Test
    fun `a readable link shows its address and fingerprint and can be swapped`() {
        show(PairingForm(link = link))
        compose.onNodeWithText("192.168.1.20:8790").assertIsDisplayed()
        compose.onNodeWithText("9EF5 A198 A197 B13D").assertIsDisplayed()
        compose.onNodeWithTag("PairDifferentLink").performClick()
        assertEquals(1, different)
        Shots.save(compose.onRoot(), "p7-pair-link")
    }

    @Test
    fun `without a link the field and the scan row show, the name defaults to the friendly one`() {
        show(PairingForm(problem = LinkProblem.NotALink))
        compose.onNodeWithText("My Mac").assertIsDisplayed()
        compose.onNodeWithTag("PairLink").assertIsDisplayed()
        compose.onNodeWithTag("PairProblem").assertIsDisplayed()
        compose.onNodeWithTag("PairScan").performClick()
        assertEquals(1, scans)
    }

    @Test
    fun `the form in German at 200 percent`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(PairingForm(link = link), fontScale = 2f)
        Shots.save(compose.onRoot(), "p7-pair-de-font200")
    }

    @Test
    fun `facts exist only for a readable link`() {
        assertNotNull(PairingForm(link = link).facts)
        assertNull(PairingForm(link = "nonsense").facts)
    }
}
