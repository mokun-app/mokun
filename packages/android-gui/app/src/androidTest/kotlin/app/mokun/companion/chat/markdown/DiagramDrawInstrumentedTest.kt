package app.mokun.companion.chat.markdown

import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Needs a device: the locked web views still draw, with the libraries the app carries. */
@RunWith(AndroidJUnit4::class)
class DiagramDrawInstrumentedTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private val palette = DiagramPalette("#111111", "#444444", "#eeeeee", "#cccccc", "#ff8844", dark = false)

    @Test
    fun a_formula_is_typeset() = runBlocking(Dispatchers.Main) {
        val web = WebView(context)
        DiagramWeb.lock(web, scripts = true)
        web.webViewClient = DiagramWeb.client(context)
        web.loadDataWithBaseURL("${DiagramHtml.ASSET_ORIGIN}/", DiagramHtml.math("\\frac{a}{b}", palette), "text/html", "utf-8", null)
        withTimeout(20.seconds) { while (web.ask("document.querySelectorAll('.katex').length > 0") != "true") delay(100) }
    }

    @Test
    fun a_diagram_is_drawn() = runBlocking {
        val outcome = withContext(Dispatchers.Main) { MermaidEngine(context).render("graph TD\n  A[Pack] --> B[Go]", palette) }
        assertTrue(outcome.toString().take(300), outcome is DiagramOutcome.Drawn)
    }

    private suspend fun WebView.ask(script: String): String = suspendCancellableCoroutine { go -> evaluateJavascript(script) { go.resumeWith(Result.success(it)) } }
}
