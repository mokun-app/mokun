package app.mokun.companion.chat.markdown

import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/** Needs a device: a locked diagram page cannot reach the network or a file, whatever the model wrote. */
@RunWith(AndroidJUnit4::class)
class DiagramWebLockInstrumentedTest {
    @Test
    fun a_page_that_fetches_a_foreign_origin_gets_nothing() {
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val done = CountDownLatch(1)
        var result = ""
        InstrumentationRegistry.getInstrumentation().runOnMainSync {
            val web = WebView(context)
            DiagramWeb.lock(web, scripts = true)
            web.webViewClient = DiagramWeb.client(context)
            web.addJavascriptInterface(object { @android.webkit.JavascriptInterface fun out(v: String) { result = v; done.countDown() } }, "probe")
            web.loadDataWithBaseURL(
                "${DiagramHtml.ASSET_ORIGIN}/assets/web/page.html",
                "<script>fetch('https://example.org/').then(()=>probe.out('reached'),()=>probe.out('blocked'))</script>",
                "text/html", "utf-8", null,
            )
        }
        done.await(10, TimeUnit.SECONDS)
        assertEquals("blocked", result)
    }
}
