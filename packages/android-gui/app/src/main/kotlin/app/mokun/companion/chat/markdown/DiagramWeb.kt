package app.mokun.companion.chat.markdown

import android.annotation.SuppressLint
import android.content.Context
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

/**
 * The one way a diagram or math web view is made: no network of its own, no files, no navigation, and
 * every request answered here. Only the app's bundled assets are served; anything else is refused.
 */
internal object DiagramWeb {
    private const val HOST = "appassets.androidplatform.net"

    /** The bundled web libraries are staged under `assets/web/`; without them the source text is shown. */
    fun libraryStaged(context: Context, file: String): Boolean =
        runCatching { context.assets.list("web")?.contains(file) == true }.getOrDefault(false)

    /** Whether a request may be answered at all: our own asset origin and path, over https, nothing else. */
    fun allows(scheme: String?, host: String?, path: String?): Boolean =
        scheme == "https" && host == HOST && path != null && path.startsWith("/assets/web/") && !path.contains("..")

    @SuppressLint("SetJavaScriptEnabled")
    fun lock(web: WebView, scripts: Boolean) {
        val s = web.settings
        s.javaScriptEnabled = scripts
        s.blockNetworkLoads = true
        s.blockNetworkImage = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.javaScriptCanOpenWindowsAutomatically = false
        s.setSupportMultipleWindows(false)
        s.domStorageEnabled = false
        s.cacheMode = WebSettings.LOAD_NO_CACHE
        s.setGeolocationEnabled(false)
        web.setBackgroundColor(android.graphics.Color.TRANSPARENT)
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
    }

    /** The client every diagram view carries: bundled assets answered, the rest refused, links never followed. */
    fun client(context: Context, onGone: () -> Unit = {}): WebViewClient {
        val loader = WebViewAssetLoader.Builder().setDomain(HOST).addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(context)).build()
        return object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                val url = request.url
                // The page itself, handed over as text by the app, arrives as the main frame's data URL; null lets it load.
                if (request.isForMainFrame && url.scheme == "data") return null
                if (!allows(url.scheme, url.host, url.path)) return refusal()
                return loader.shouldInterceptRequest(url) ?: refusal()
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

            override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
                onGone()
                return true
            }
        }
    }

    private fun refusal() = WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(ByteArray(0)))
}
