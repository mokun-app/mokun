package app.mokun.companion.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.automations.AgentsReply
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import app.mokun.kit.browser.PageInput
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonObject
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
class BrowserPageTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private val sent = mutableListOf<Pair<String, JsonObject>>()
    private val line = AgentsLine { method, params, _ -> sent += method to params; AgentsReply.Answered(true, null) }
    private val never = FrameSource { _, _, _ -> kotlinx.coroutines.awaitCancellation() }

    /** A page drawn by hand: a header band and a button, so the fit and the position can be seen. */
    private fun page(): Bitmap = Bitmap.createBitmap(400, 800, Bitmap.Config.ARGB_8888).also {
        val canvas = Canvas(it)
        canvas.drawColor(Color.rgb(250, 247, 240))
        val paint = Paint().apply { color = Color.rgb(40, 90, 160) }
        canvas.drawRect(0f, 0f, 400f, 80f, paint)
        paint.color = Color.rgb(230, 120, 40)
        canvas.drawRect(100f, 380f, 300f, 440f, paint)
    }

    private fun show(state: BrowserPaneState, withImage: Boolean = true, dark: Boolean = false, fontScale: Float = 1f, connected: Boolean = true): BrowserViewModel {
        val model = BrowserViewModel("s1", never, line)
        val ui = BrowserUi(state, if (withImage) FrameImage(page(), FrameMeta(1, "image/png", 400, 800)) else null, connected)
        compose.setContent { SliceFrame(dark, fontScale) { BrowserContent(ui, model, onBack = {}) } }
        return model
    }

    private val loaded = BrowserPaneState(url = "https://example.test/shop", title = "Shop", canGoBack = true, viewportWidth = 400.0, viewportHeight = 800.0, tabCount = 1)

    private fun shot(name: String) = Shots.save(compose.onRoot(), "p7-browser-$name")

    @Test
    fun `the page in light, with its bars`() {
        show(loaded)
        compose.onNodeWithTag("BrowserSurface").assertIsDisplayed()
        compose.onNodeWithTag("BrowserBack").assertIsDisplayed()
        compose.onNodeWithTag("BrowserForward").assertIsNotEnabled()
        shot("light")
    }

    @Test
    fun `the page in dark`() {
        show(loaded, dark = true)
        shot("dark")
    }

    @Test
    fun `a blank page invites an address, in German too`() {
        RuntimeEnvironment.setQualifiers("+de")
        show(BrowserPaneState(url = "about:blank"), withImage = false)
        compose.onNodeWithTag("BrowserReload").assertIsNotEnabled()
        shot("blank-de")
    }

    @Test
    fun `a crashed tab and a load error show their way out at 200 percent font`() {
        show(loaded.copy(activeTabCrashed = true, loadError = "net::ERR_CONNECTION_REFUSED"), fontScale = 2f, connected = false)
        compose.onNodeWithTag("BrowserCrashedReload").assertIsDisplayed()
        compose.onNodeWithTag("BrowserCrashedReload").performClick()
        assertEquals("reload", (sent.single().second["action"] as kotlinx.serialization.json.JsonPrimitive).content)
        shot("crashed-font200")
    }

    @Test
    fun `the keyboard button opens a field whose text reaches the page`() {
        show(loaded)
        compose.onNodeWithTag("BrowserKeyboard").performClick()
        compose.onNodeWithTag("BrowserTyping").assertIsDisplayed()
        compose.onNodeWithTag("BrowserBackspace").performClick()
        compose.waitUntil(5_000) { sent.any { it.first == "browserPaneInput" } }
        assertEquals(PageInput.Key("Backspace"), PageInput.of(sent.first { it.first == "browserPaneInput" }.second["event"] as JsonObject))
        shot("typing")
    }

    @Test
    fun `a tap on the picture is sent as a click in page pixels`() {
        val model = show(loaded)
        model.applyForTest(BrowserUi(loaded, FrameImage(page(), FrameMeta(1, "image/png", 400, 800))))
        compose.onNodeWithTag("BrowserSurface").performTouchInput { click(center) }
        compose.waitUntil(5_000) { sent.any { it.first == "browserPaneInput" } }
        val click = PageInput.of(sent.first { it.first == "browserPaneInput" }.second["event"] as JsonObject) as PageInput.Click
        assertTrue(click.x in 0.0..399.0 && click.y in 0.0..799.0, "inside the page: $click")
        assertEquals("left", click.button)
    }
}
