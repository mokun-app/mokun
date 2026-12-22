package app.mokun.companion.browser

import android.graphics.Bitmap
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.automations.AgentsReply
import app.mokun.kit.browser.FramePacing
import app.mokun.kit.browser.PageInput
import app.mokun.kit.browser.PageInputQueue
import app.mokun.kit.browser.Pt
import app.mokun.kit.browser.Sz
import app.mokun.kit.browser.ViewportMapping
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** The picture on screen; a new value for every frame, even when the bitmap object is reused. */
data class FrameImage(val bitmap: Bitmap, val meta: FrameMeta)

data class BrowserUi(
    val state: BrowserPaneState? = null,
    val image: FrameImage? = null,
    /** False from the first failed poll until one is answered again. */
    val connected: Boolean = true,
    val notice: Notice? = null,
) {
    enum class Notice { OpenFailed }
}

/**
 * The chat's browser page: the picture of the computer's page by long poll, and what a person does to it
 * (address, history, touches, typing). The poll runs between [start] and [stop]; the page is the computer's,
 * so nothing here decides what a page may do.
 */
class BrowserViewModel(
    private val sessionId: String,
    private val source: FrameSource,
    private val line: AgentsLine,
    private val bitmaps: FrameBitmaps = FrameBitmaps(),
    private val work: CoroutineDispatcher = Dispatchers.Default,
    private val restoreScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
) : ViewModel() {
    private val _ui = MutableStateFlow(BrowserUi())
    val ui: StateFlow<BrowserUi> = _ui

    private var poll: Job? = null
    private var lastSeq: Long? = null
    private val queue = PageInputQueue()
    private var pump: Job? = null
    private var resizeJob: Job? = null
    private var lastResize: Triple<Int, Int, Double>? = null
    private var original: Sz? = null

    fun start() {
        if (poll?.isActive == true) return
        poll = viewModelScope.launch { pollLoop() }
    }

    /** Leaving the page or the app: the poll ends, so the computer is not asked for pictures nobody sees. */
    fun stop() {
        poll?.cancel()
        poll = null
    }

    private suspend fun pollLoop() {
        var failures = 0
        while (true) {
            val read = source.read(sessionId, lastSeq, FRAME_WAIT_MS)
            if (read == null) {
                failures++
                _ui.update { it.copy(connected = false) }
            } else {
                failures = 0
                apply(read)
            }
            FramePacing.pauseMs(answered = read != null, appActive = true, failures = failures)?.let { delay(it) }
        }
    }

    private suspend fun apply(read: FrameRead) {
        val image = read.image?.let { bytes -> withContext(work) { bitmaps.decode(bytes) } }
        val meta = read.meta
        if (meta != null) lastSeq = meta.seq
        val state = read.state
        if (state != null && original == null) original = state.viewportWidth?.let { w -> state.viewportHeight?.let { Sz(w, it) } }
        _ui.update {
            it.copy(
                state = state ?: it.state,
                image = if (image != null && meta != null) FrameImage(image, meta) else it.image,
                connected = true,
                // A slow computer opens the page after the call gave up: the page on screen answers the notice.
                notice = it.notice.takeUnless { _ -> state != null && !state.isBlank && state.url != it.state?.url },
            )
        }
    }

    fun navigate(address: String) {
        val url = address.trim()
        if (url.isEmpty()) return
        act("browserPaneNavigate", buildJsonObject { put("url", url) })
    }

    /** `back`, `forward` or `reload`. */
    fun navigateAction(action: String) = act("browserPaneNavigate", buildJsonObject { put("action", action) })

    /** The model of a screenshot test starts from the picture it is given. */
    internal fun applyForTest(ui: BrowserUi) { _ui.value = ui }

    fun dismissNotice() = _ui.update { it.copy(notice = null) }

    private fun act(method: String, params: JsonObject) {
        viewModelScope.launch {
            val reply = line.call(method, params, sessionId)
            val taken = reply is AgentsReply.Answered && reply.accepted && reply.result?.get("success")?.toString() != "false"
            _ui.update { it.copy(notice = if (taken) null else BrowserUi.Notice.OpenFailed) }
        }
    }

    fun tap(at: Pt, container: Sz) = click(at, container, "left")

    fun longPress(at: Pt, container: Sz) = click(at, container, "right")

    private fun click(at: Pt, container: Sz, button: String) {
        val point = pagePoint(at, container) ?: return
        send(PageInput.Click(point.x, point.y, button))
    }

    /** A finger moved by [travel] points from [at]: the page scrolls by what that is in its own pixels. */
    fun pan(at: Pt, travel: Sz, container: Sz) {
        val geometry = geometry(container) ?: return
        val point = ViewportMapping.viewportPoint(at, geometry.first, geometry.second) ?: return
        val delta = ViewportMapping.wheelDelta(travel, geometry.first, geometry.second)
        send(PageInput.Wheel(point.x, point.y, delta.width, delta.height))
    }

    fun send(input: PageInput) {
        queue.enqueue(input)
        if (pump?.isActive == true) return
        pump = viewModelScope.launch {
            while (true) {
                val next = queue.next() ?: break
                line.call("browserPaneInput", buildJsonObject { put("event", next.payload) }, sessionId)
            }
        }
    }

    private fun pagePoint(at: Pt, container: Sz): Pt? =
        geometry(container)?.let { (rect, viewport) -> ViewportMapping.viewportPoint(at, rect, viewport) }

    private fun geometry(container: Sz): Pair<app.mokun.kit.browser.Rc, Sz>? {
        val ui = _ui.value
        val image = ui.image?.meta ?: return null
        val state = ui.state
        val viewport = Sz(state?.viewportWidth ?: image.width.toDouble(), state?.viewportHeight ?: image.height.toDouble())
        return ViewportMapping.imageRect(container, Sz(image.width.toDouble(), image.height.toDouble())) to viewport
    }

    /** The page area changed: after a short rest the computer's viewport follows, at the screen's scale. */
    fun resize(area: Sz, screenScale: Double) {
        val target = ViewportMapping.resizeTarget(area) ?: return
        val scale = ViewportMapping.deviceScaleFactor(screenScale)
        val wanted = Triple(target.first, target.second, scale)
        if (wanted == lastResize) return
        resizeJob?.cancel()
        resizeJob = viewModelScope.launch {
            delay(RESIZE_DEBOUNCE_MS)
            lastResize = wanted
            sendResize(target.first, target.second, scale)
        }
    }

    private suspend fun sendResize(width: Int, height: Int, scale: Double) {
        line.call("browserPaneResize", buildJsonObject { put("width", width); put("height", height); put("deviceScaleFactor", scale) }, sessionId)
    }

    /** The page the chat's browser was before this page resized it comes back, so the desktop pane is not left phone-sized. */
    override fun onCleared() = restoreViewport()

    internal fun restoreViewport() {
        val size = original
        if (lastResize != null && size != null) {
            restoreScope.launch { sendResize(size.width.toInt(), size.height.toInt(), 1.0) }
        }
    }

    private companion object {
        /** @provenance contract: the frame route holds a request at most 5000 ms; the iPhone client asks for 1000. */
        const val FRAME_WAIT_MS = 1_000
        /** @provenance design: lets a keyboard or rotation animation settle before the page is resized. */
        const val RESIZE_DEBOUNCE_MS = 150L
    }
}
