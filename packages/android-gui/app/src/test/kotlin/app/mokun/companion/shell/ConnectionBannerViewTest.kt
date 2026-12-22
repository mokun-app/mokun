package app.mokun.companion.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.ui.Modifier
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import app.mokun.client.connection.StopReason
import app.mokun.companion.support.Shots
import app.mokun.companion.support.ThemedForTest
import app.mokun.design.theme.MokunTheme
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [35], qualifiers = "w411dp-h891dp-xxhdpi")
class ConnectionBannerViewTest {
    @get:Rule
    val compose = createComposeRule()

    private val actions = mutableListOf<StopAction>()

    private fun show(banner: ConnectionBanner, dark: Boolean = false) {
        compose.setContent {
            ThemedForTest(dark = dark) {
                Box(Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground)) { ConnectionBannerView(banner, { actions += it }) }
            }
        }
    }

    @Test
    fun `connecting names the computer in a capsule centred on the screen`() {
        show(ConnectionBanner.Connecting)
        val text = compose.onNodeWithText("Connecting to your Mac", useUnmergedTree = true).assertIsDisplayed().getBoundsInRoot()
        val leftGap = text.left
        val rightGap = 411.dp - text.right
        // The breathing dot sits left of the words, so the words alone start that much further right.
        assertTrue(leftGap > 60.dp && rightGap > 60.dp, "capsule hugs an edge: $leftGap / $rightGap")
        Shots.save(compose.onRoot(), "banner-connecting")
    }

    @Test
    fun `an unanswered attempt says what to check and retries on the round button`() {
        show(ConnectionBanner.Unreachable(lastSyncedAt = null))
        compose.onNodeWithText("Mac unreachable", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("Is it asleep, or is Mokun closed there?", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("Try again").performClick()
        assertEquals(listOf(StopAction.Retry), actions)
        Shots.save(compose.onRoot(), "banner-unreachable")
    }

    @Test
    fun `the hint ends with when the phone last heard from the computer`() {
        show(ConnectionBanner.Unreachable(lastSyncedAt = System.currentTimeMillis() - 60_000), dark = true)
        compose.onNodeWithText("Last synced", substring = true, useUnmergedTree = true).assertIsDisplayed()
        Shots.save(compose.onRoot(), "banner-unreachable-dark")
    }

    @Test
    fun `a stop keeps its sentence and its one way out`() {
        show(ConnectionBanner.Stopped(StopReason.NeedsPairing, null))
        compose.onNodeWithText("Pair again").performClick()
        assertEquals(listOf(StopAction.PairAgain), actions)
        Shots.save(compose.onRoot(), "banner-stopped")
    }
}
