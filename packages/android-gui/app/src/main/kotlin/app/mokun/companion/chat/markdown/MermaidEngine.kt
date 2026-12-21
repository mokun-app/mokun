package app.mokun.companion.chat.markdown

import android.content.Context
import android.webkit.JavascriptInterface
import android.webkit.WebView
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout

/** What drawing one diagram came to. */
internal sealed interface DiagramOutcome {
    data class Drawn(val svg: String, val aspect: Float) : DiagramOutcome

    /** Mermaid rejected the source; the same source fails the same way. */
    data class Invalid(val message: String) : DiagramOutcome

    /** The engine is missing, died or timed out; a retry may work. */
    data object Unavailable : DiagramOutcome
}

/**
 * The one Mermaid engine of the app: a lazily created hidden web view that loads the bundled library once
 * and turns (source, theme) into an SVG string. Calls run one at a time, a draw ends after [DEADLINE_MS],
 * finished outcomes are kept ([CACHE_CAPACITY] of them), and a web view whose render process died is
 * replaced once.
 */
internal class MermaidEngine(private val context: Context) {
    private val gate = Mutex()
    private var web: WebView? = null
    private var ready: CompletableDeferred<Boolean>? = null
    private var pending: CompletableDeferred<DiagramOutcome>? = null
    private var requestId = 0
    private val cache = object : LinkedHashMap<String, DiagramOutcome>(CACHE_CAPACITY, LOAD_FACTOR, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, DiagramOutcome>) = size > CACHE_CAPACITY
    }

    fun cached(source: String, palette: DiagramPalette): DiagramOutcome? = cache[key(source, palette)]

    /** Must be called on the main thread. */
    suspend fun render(source: String, palette: DiagramPalette): DiagramOutcome {
        cached(source, palette)?.let { return it }
        if (!DiagramWeb.libraryStaged(context, "mermaid.min.js")) return DiagramOutcome.Unavailable
        val outcome = gate.withLock {
            cached(source, palette)?.let { return@withLock it }
            var result = attempt(source, palette)
            if (result is DiagramOutcome.Unavailable) result = attempt(source, palette)
            result
        }
        if (outcome !is DiagramOutcome.Unavailable) cache[key(source, palette)] = outcome
        return outcome
    }

    private suspend fun attempt(source: String, palette: DiagramPalette): DiagramOutcome {
        val view = web ?: start(palette).also { web = it }
        val started = try {
            withTimeout(DEADLINE_MS) { ready!!.await() }
        } catch (_: TimeoutCancellationException) {
            false
        }
        if (!started) {
            discard()
            return DiagramOutcome.Unavailable
        }
        val id = ++requestId
        val deferred = CompletableDeferred<DiagramOutcome>().also { pending = it }
        view.evaluateJavascript("draw($id, ${DiagramHtml.scriptLiteral(source)}, ${DiagramHtml.themeJson(palette)});", null)
        return try {
            withTimeout(DEADLINE_MS) { deferred.await() }
        } catch (_: TimeoutCancellationException) {
            discard()
            DiagramOutcome.Unavailable
        }
    }

    private fun start(palette: DiagramPalette): WebView {
        val view = WebView(context)
        DiagramWeb.lock(view, scripts = true)
        view.webViewClient = DiagramWeb.client(context) { discard() }
        view.addJavascriptInterface(Bridge(), "mokun")
        view.measure(CANVAS_W, CANVAS_H)
        view.layout(0, 0, CANVAS_W, CANVAS_H)
        ready = CompletableDeferred()
        view.loadDataWithBaseURL("${DiagramHtml.ASSET_ORIGIN}/", DiagramHtml.engine(palette), "text/html", "utf-8", null)
        return view
    }

    /** Drops the web view and whatever waited on it; the next draw starts a fresh page. */
    private fun discard() {
        pending?.complete(DiagramOutcome.Unavailable)
        ready?.complete(false)
        pending = null
        web?.destroy()
        web = null
        ready = null
    }

    /** The page answers on a thread of the web view's own. The view is never attached to a window, so its own `post` would wait forever. */
    private inner class Bridge {
        @JavascriptInterface
        fun ready() {
            context.mainExecutor.execute { ready?.complete(true) }
        }

        @JavascriptInterface
        fun svg(id: Int, svg: String) {
            context.mainExecutor.execute { if (id == requestId) pending?.complete(DiagramOutcome.Drawn(svg, aspectOf(svg))) }
        }

        @JavascriptInterface
        fun invalid(id: Int, message: String) {
            context.mainExecutor.execute { if (id == requestId) pending?.complete(DiagramOutcome.Invalid(message)) }
        }
    }

    private fun aspectOf(svg: String): Float {
        val box = VIEW_BOX.find(svg)?.groupValues ?: return DEFAULT_ASPECT
        val w = box[1].toFloatOrNull() ?: return DEFAULT_ASPECT
        val h = box[2].toFloatOrNull() ?: return DEFAULT_ASPECT
        return if (w > 0 && h > 0) w / h else DEFAULT_ASPECT
    }

    private fun key(source: String, palette: DiagramPalette) = "${palette.dark}\u0000$source"

    companion object {
        /** Longest a single draw may run: it only bounds a hung engine so the queue behind it cannot stall. @provenance cap */
        const val DEADLINE_MS = 20_000L

        /** A long chat holds a handful of diagrams; an SVG is tens of kilobytes. @provenance design */
        const val CACHE_CAPACITY = 48

        private const val LOAD_FACTOR = 0.75f
        private const val DEFAULT_ASPECT = 1.6f
        private val VIEW_BOX = Regex("viewBox=\"[-\\d.]+[ ,]+[-\\d.]+[ ,]+([\\d.]+)[ ,]+([\\d.]+)\"")

        /** Wide enough that diagram types which read their container width (Gantt) are not squeezed. @provenance design */
        private const val CANVAS_W = 1_200
        private const val CANVAS_H = 900
    }
}
