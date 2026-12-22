package app.mokun.companion.browser

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTouchInput
import app.mokun.client.wire.HostKind
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.automations.AgentsReply
import app.mokun.companion.projects.SliceFrame
import app.mokun.companion.support.Shots
import app.mokun.kit.browser.PageInput
import app.mokun.kit.browser.Rc
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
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

    private val loaded = BrowserPaneState(
        url = "https://example.test/shop", title = "Shop", canGoBack = true, viewportWidth = 400.0, viewportHeight = 800.0,
        tabs = listOf(BrowserTab("t1", "Shop", "https://example.test/shop", active = true, crashed = false, favicon = null)),
    )

    private fun uiOf(state: BrowserPaneState?, withImage: Boolean = true, connected: Boolean = true, hasAnswer: Boolean = true, launchpad: BrowserLaunchpad? = null, diagnostics: BrowserDiagnostics? = null, notice: BrowserUi.Notice? = null) =
        BrowserUi(
            state, if (withImage) FrameImage(page(), FrameMeta(1, "image/png", 400, 800)) else null, connected, hasAnswer, notice, launchpad, diagnostics,
        )

    private fun show(ui: BrowserUi, dark: Boolean = false, fontScale: Float = 1f, hostKind: HostKind = HostKind.Mac): BrowserViewModel {
        val model = BrowserViewModel("s1", never, line)
        compose.setContent { SliceFrame(dark, fontScale) { BrowserContent(ui, model, onBack = {}, hostKind = hostKind) } }
        return model
    }

    private fun show(state: BrowserPaneState?, withImage: Boolean = true, dark: Boolean = false, fontScale: Float = 1f, connected: Boolean = true) =
        show(uiOf(state, withImage, connected), dark, fontScale)

    private fun shot(name: String) = Shots.save(compose.onRoot(), "p7-browser-$name")

    private fun text(call: Pair<String, JsonObject>, key: String) = (call.second[key] as JsonPrimitive).content

    private fun called(method: String) = sent.filter { it.first == method }

    @Test
    fun `the page in light, with its bars and its title`() {
        show(loaded)
        compose.onNodeWithTag("BrowserSurface").assertIsDisplayed()
        compose.onNodeWithTag("BrowserTitle").assertTextContains("Shop")
        compose.onNodeWithTag("BrowserBack").assertIsDisplayed()
        compose.onNodeWithTag("BrowserForward").assertIsNotEnabled()
        compose.onNodeWithTag("BrowserTabs").assertDoesNotExist()
        shot("light")
    }

    @Test
    fun `the page in dark`() {
        show(loaded, dark = true)
        shot("dark")
    }

    @Test
    fun `a loading page shows the spinner`() {
        show(loaded.copy(loading = true))
        compose.onNodeWithTag("BrowserLoading").assertIsDisplayed()
    }

    @Test
    fun `a blank page shows the start page with its servers and recent pages, in German too`() {
        RuntimeEnvironment.setQualifiers("+de")
        val launchpad = BrowserLaunchpad(
            servers = listOf(BrowserLaunchpad.Server("http://localhost:5173/", 5173, System.currentTimeMillis() - 120_000, "dev", null)),
            recent = listOf(BrowserLaunchpad.Recent("https://docs.example.test/start", "Start here", null), BrowserLaunchpad.Recent("https://www.shop.example.test/", "", null)),
        )
        show(uiOf(BrowserPaneState(url = "about:blank"), withImage = false, launchpad = launchpad))
        compose.onNodeWithTag("BrowserReload").assertIsEnabled()
        compose.onNodeWithTag("BrowserLaunchpad").assertIsDisplayed()
        compose.onNodeWithTag("BrowserServer").assertIsDisplayed()
        shot("launchpad-de")
        compose.onNodeWithText("Start here").performScrollTo().performClick()
        compose.waitUntil(5_000) { called("browserPaneNavigate").isNotEmpty() }
        assertEquals("https://docs.example.test/start", text(called("browserPaneNavigate").single(), "url"))
    }

    @Test
    fun `before the computer answered there is no start page`() {
        show(uiOf(null, withImage = false, hasAnswer = false))
        compose.onNodeWithTag("BrowserLaunchpad").assertDoesNotExist()
    }

    @Test
    fun `an empty launchpad is the hero alone`() {
        show(uiOf(BrowserPaneState(), withImage = false, launchpad = BrowserLaunchpad()))
        compose.onNodeWithTag("BrowserLaunchpad").assertIsDisplayed()
        compose.onNodeWithTag("BrowserServer").assertDoesNotExist()
        compose.onNodeWithTag("BrowserRecent").assertDoesNotExist()
    }

    @Test
    fun `a certificate warning covers the page, goes back, and proceeds only when it may`() {
        val certificate = BrowserCertificate("printer.example.test", BrowserCertificate.Kind.Untrusted, "ERR_CERT_AUTHORITY_INVALID", canProceed = true)
        show(loaded.copy(certificate = certificate, loadError = BrowserLoadError("https://printer.example.test/", "net::ERR_CERT_AUTHORITY_INVALID", null)))
        compose.onNodeWithTag("BrowserCertificate").assertIsDisplayed()
        compose.onNodeWithTag("BrowserLoadTask").assertDoesNotExist()
        shot("certificate")
        compose.onNodeWithTag("BrowserCertificateProceed").performClick()
        compose.onNodeWithTag("BrowserCertificateBack").performClick()
        compose.waitUntil(5_000) { called("browserPaneNavigate").size == 2 }
        assertEquals(listOf("proceedUnsafe", "dismissWarning"), called("browserPaneNavigate").map { text(it, "action") })
    }

    @Test
    fun `a certificate nobody may accept has no way past it`() {
        show(loaded.copy(certificate = BrowserCertificate("revoked.example.test", BrowserCertificate.Kind.Other, "ERR_CERT_REVOKED", canProceed = false)))
        compose.onNodeWithTag("BrowserCertificateBack").assertIsDisplayed()
        compose.onNodeWithTag("BrowserCertificateProceed").assertDoesNotExist()
    }

    @Test
    fun `a crashed tab and a load error show their way out at 200 percent font`() {
        val task = BrowserDevTask("t", "npm run dev", running = false, exitCode = 1, signal = null, log = listOf("Error: port in use"))
        show(uiOf(loaded.copy(tabs = loaded.tabs.map { it.copy(crashed = true) }, loadError = BrowserLoadError("http://localhost:5173/", "net::ERR_CONNECTION_REFUSED", task)), connected = false), fontScale = 2f)
        compose.onNodeWithTag("BrowserCrashedReload").assertIsDisplayed()
        compose.onNodeWithTag("BrowserLoadTask").assertIsDisplayed()
        compose.onNodeWithTag("BrowserCrashedReload").performClick()
        assertEquals("reload", text(sent.single(), "action"))
        shot("crashed-font200")
    }

    @Test
    fun `the log counts and a notice show once, and the notice goes away when touched`() {
        val model = show(uiOf(loaded, diagnostics = BrowserDiagnostics(3, 1), notice = BrowserUi.Notice.Reason("The page is busy.")))
        compose.onNodeWithTag("BrowserDiagnostics").assertTextContains("3 errors in the console · 1 request failed")
        compose.onNodeWithTag("BrowserNotice").assertTextContains("The page is busy.")
        model.applyForTest(BrowserUi(notice = BrowserUi.Notice.Reason("x")))
        compose.onNodeWithTag("BrowserNotice").performClick()
        assertTrue(model.ui.value.notice == null)
    }

    @Test
    fun `the dock names who drives, stops the run and hands the page over and back`() {
        val intent = AgentIntent(3, AgentIntent.Verb.Click, Rc(100.0, 380.0, 200.0, 60.0), null, 2, 5, 100.0, "t1")
        show(loaded.copy(agentActing = true, agentIntent = intent, lastAction = BrowserLastAction("agent", "Clicked Buy")))
        compose.onNodeWithTag("BrowserAgentDock").assertIsDisplayed()
        compose.onNodeWithText("Step 2 of 5 · Clicked Buy").assertIsDisplayed()
        shot("agent-dock")
        compose.onNodeWithTag("BrowserAgentTake").performClick()
        compose.onNodeWithTag("BrowserAgentStop").performClick()
        compose.waitUntil(5_000) { called("cancel").isNotEmpty() && called("browserPaneDrive").isNotEmpty() }
        assertEquals("take", text(called("browserPaneDrive").single(), "action"))
    }

    @Test
    fun `while the person drives the dock offers the way back`() {
        show(loaded.copy(userDriving = true, lastAction = BrowserLastAction("user", "Scrolled")), dark = true)
        compose.onNodeWithTag("BrowserAgentRelease").performClick()
        compose.waitUntil(5_000) { called("browserPaneDrive").isNotEmpty() }
        assertEquals("release", text(called("browserPaneDrive").single(), "action"))
        shot("agent-driving-dark")
    }

    @Test
    fun `with more than one tab the header offers them, and choosing one selects it`() {
        val two = loaded.copy(tabs = loaded.tabs + BrowserTab("t2", "Cart", "https://example.test/cart", active = false, crashed = false, favicon = null))
        show(two)
        compose.onNodeWithText("2 tabs").performClick()
        compose.onNodeWithTag("BrowserTab-t2").performClick()
        compose.waitUntil(5_000) { called("browserPaneNavigate").isNotEmpty() }
        assertEquals("t2", text(called("browserPaneNavigate").single(), "tabId"))
    }

    @Test
    fun `an alert has one button, a confirm two, and the answer goes to the page`() {
        show(loaded.copy(prompt = BrowserPrompt("p1", "example.test", BrowserPrompt.Kind.Dialog("alert", "Saved.", ""))))
        compose.onNodeWithText("example.test says").assertIsDisplayed()
        compose.onNodeWithText("Saved.").assertIsDisplayed()
        compose.onNodeWithText("Cancel").assertDoesNotExist()
        compose.onNodeWithText("OK").performClick()
        compose.waitUntil(5_000) { called("browserPanePrompt").isNotEmpty() }
        val answer = called("browserPanePrompt").single()
        assertEquals("true", text(answer, "accept"))
        assertTrue("value" !in answer.second)
    }

    @Test
    fun `cancelling a confirm answers no`() {
        show(loaded.copy(prompt = BrowserPrompt("p3", "example.test", BrowserPrompt.Kind.Dialog("confirm", "Delete it?", ""))))
        compose.onNodeWithText("Cancel").performClick()
        compose.waitUntil(5_000) { called("browserPanePrompt").isNotEmpty() }
        assertEquals("false", text(called("browserPanePrompt").single(), "accept"))
    }

    @Test
    fun `a list the page opened is chosen by index, and a disabled entry cannot be`() {
        val options = listOf(BrowserPrompt.Option("Small", false), BrowserPrompt.Option("Large", false), BrowserPrompt.Option("Sold out", true))
        show(loaded.copy(prompt = BrowserPrompt("p4", "example.test", BrowserPrompt.Kind.Select(options, 0))))
        compose.onNodeWithText("Choose an option").assertIsDisplayed()
        shot("select")
        compose.onNodeWithText("Sold out").performClick()
        compose.onNodeWithText("Large").performClick()
        compose.waitUntil(5_000) { called("browserPanePrompt").isNotEmpty() }
        val answer = called("browserPanePrompt").single()
        assertEquals("1", text(answer, "index"))
        assertEquals("true", text(answer, "accept"))
    }

    @Test
    fun `signing in sends username and password once`() {
        show(loaded.copy(prompt = BrowserPrompt("p5", "staging.example.test", BrowserPrompt.Kind.Auth("Staging area"))))
        compose.onNodeWithText("Sign in to staging.example.test").assertIsDisplayed()
        compose.onNodeWithText("Staging area").assertIsDisplayed()
        compose.onNodeWithTag("BrowserAuthUser").performTextInput("ada")
        compose.onNodeWithTag("BrowserAuthPassword").performTextInput("not-a-real-secret")
        shot("auth")
        compose.onNodeWithTag("BrowserPromptConfirm").performClick()
        compose.waitUntil(5_000) { called("browserPanePrompt").isNotEmpty() }
        val answer = called("browserPanePrompt").single()
        assertEquals("ada", text(answer, "username"))
        assertEquals("not-a-real-secret", text(answer, "password"))
    }

    @Test
    fun `a file chooser names the computer that has to answer it`() {
        show(loaded.copy(prompt = BrowserPrompt("p6", "example.test", BrowserPrompt.Kind.ComputerOnly(file = true))))
        compose.onNodeWithText("This page wants you to choose a file. Answer it on the Mac.").assertIsDisplayed()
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
