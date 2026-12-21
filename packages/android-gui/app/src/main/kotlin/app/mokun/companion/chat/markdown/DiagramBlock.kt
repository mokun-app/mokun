package app.mokun.companion.chat.markdown

import android.annotation.SuppressLint
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import app.mokun.design.theme.MokunTheme

internal enum class DiagramKind { Mermaid, Math }

private val engines = HashMap<android.content.Context, MermaidEngine>()

private fun Color.hex(): String = "#%06X".format(toArgb() and 0xFFFFFF)

/**
 * A diagram or a formula. Both draw in a web view that has no network at all (`DiagramWeb`); when the
 * bundled library is missing or the diagram cannot be drawn, the source text is shown instead.
 */
@Composable
internal fun DiagramBlock(kind: DiagramKind, source: String) {
    val context = LocalContext.current.applicationContext
    val colors = MokunTheme.colors
    val palette = remember(colors) {
        DiagramPalette(colors.ink.hex(), colors.inkSecondary.hex(), colors.panelMuted.hex(), colors.border.hex(), colors.accent.hex(), colors.isDark)
    }
    when (kind) {
        DiagramKind.Math -> {
            val staged = remember { DiagramWeb.libraryStaged(context, "katex.min.js") }
            if (staged) WebBlock(DiagramHtml.math(source, palette), scripts = true) else CodeBlock("", source, embedded = false)
        }
        DiagramKind.Mermaid -> {
            val engine = remember { engines.getOrPut(context) { MermaidEngine(context) } }
            var outcome by remember(source, palette) { mutableStateOf(engine.cached(source, palette)) }
            LaunchedEffect(source, palette) { if (outcome == null) outcome = engine.render(source, palette) }
            when (val shown = outcome) {
                is DiagramOutcome.Drawn -> WebBlock(DiagramHtml.svg(shown.svg, palette), scripts = false, aspect = shown.aspect)
                null -> Box(Modifier.fillMaxWidth().height(LOADING_HEIGHT)) { CircularProgressIndicator(strokeWidth = 2.dp) }
                else -> CodeBlock("mermaid", source)
            }
        }
    }
}

/** A self-sizing web view over one finished page. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun WebBlock(html: String, scripts: Boolean, aspect: Float? = null) {
    // Not keyed by the page: the view outlives a page change and reports into this one state.
    var height by remember { mutableStateOf(DEFAULT_HEIGHT) }
    AndroidView(
        modifier = if (aspect != null) Modifier.fillMaxWidth().aspectRatio(aspect) else Modifier.fillMaxWidth().height(height),
        factory = { context ->
            WebView(context).also { web ->
                DiagramWeb.lock(web, scripts)
                web.webViewClient = DiagramWeb.client(context)
                if (scripts) web.addJavascriptInterface(HeightBridge(web) { px -> height = px.toFloat().dp }, "mokun")
            }
        },
        update = { web ->
            if (web.tag != html) {
                web.tag = html
                web.loadDataWithBaseURL("${DiagramHtml.ASSET_ORIGIN}/", html, "text/html", "utf-8", null)
            }
        },
    )
}

private class HeightBridge(private val web: WebView, private val onHeight: (Double) -> Unit) {
    @JavascriptInterface
    fun height(px: Double) {
        if (px > 0) web.post { onHeight(px) }
    }
}

private val DEFAULT_HEIGHT: Dp = 44.dp
private val LOADING_HEIGHT: Dp = 120.dp
