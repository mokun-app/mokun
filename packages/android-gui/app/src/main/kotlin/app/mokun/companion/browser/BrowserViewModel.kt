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
import app.mokun.companion.projects.bool
import app.mokun.companion.projects.str
import kotlinx.serialization.json.put

/** The picture on screen; a new value for every frame, even when the bitmap object is reused. */
data class FrameImage(val bitmap: Bitmap, val meta: FrameMeta)

/** Where a tap left the page's focus; [seq] rises with every report, so a tap into another field is a change even when both take text. */
data class PageFocus(val seq: Int, val takesText: Boolean)

data class BrowserUi(
    val state: BrowserPaneState? = null,
    val image: FrameImage? = null,
    /** False from the first failed poll until one is answered again. */
    val connected: Boolean = true,
    /** The first read answered: until then "no page" would be a guess. */
    val hasAnswer: Boolean = false,
    val notice: Notice? = null,
    val launchpad: BrowserLaunchpad? = null,
    val diagnostics: BrowserDiagnostics? = null,
    val focus: PageFocus? = null,
    /** Ids of prompts answered or hidden here; only ids, never what was typed into them. */
    val answeredPrompts: Set<String> = emptySet(),
    val hiddenPrompts: Set<String> = emptySet(),
) {
    sealed interface Notice {
        data object OpenFailed : Notice

        data object AnswerFailed : Notice

        data object NotConnected : Notice

        /** The computer's own words for a refusal. */
        data class Reason(val text: String) : Notice
    }

    /** The page's prompt, unless it was answered (a refusal brings it back) or hidden because only the computer can answer it. */
    val prompt: BrowserPrompt?
        get() = state?.prompt?.takeUnless { it.id in answeredPrompts || it.id in hiddenPrompts }
}

/** One call to the computer's pane, read as the pane answers: whether it took, why not, and after a click whether a text field has the focus. */
internal class PaneAnswer(val taken: Boolean, val reason: String?, val editable: Boolean?, val answered: Boolean) {
    fun notice(fallback: BrowserUi.Notice): BrowserUi.Notice? = when {
        taken -> null
        !answered -> BrowserUi.Notice.NotConnected
        else -> reason?.let(BrowserUi.Notice::Reason) ?: fallback
    }

    companion object {
        fun of(reply: AgentsReply): PaneAnswer = when (reply) {
            is AgentsReply.Answered -> {
                val result = reply.result
                PaneAnswer(reply.accepted && result?.bool("success") != false, result?.str("reason") ?: result?.str("error"), result?.bool("editable"), answered = true)
            }
            AgentsReply.NoAnswer -> PaneAnswer(taken = false, reason = null, editable = null, answered = false)
        }
    }
}

/**
 * The chat's browser page: the picture of the computer's page by long poll, and what a person does to it
 * (address, history, touches, typing, answering the page's own prompts, taking the page from the agent). The poll
 * runs between [start] and [stop]; the page is the computer's, so nothing here decides what a page may do.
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
    private var area: Pair<Sz, Double>? = null
    private var original: Sz? = null
    private var opened: BrowserTarget? = null

    /** A restore the computer has not acknowledged: the pane may still show the phone's size, so the next start takes this as the original. */
    private var pendingRestore: Sz? = null
    private val diagnostics = DiagnosticsWatch(line, sessionId, { viewModelScope }) { counts -> _ui.update { it.copy(diagnostics = counts) } }

    fun start() {
        if (poll?.isActive == true) return
        lastSeq = null
        lastResize = null
        _ui.update { it.copy(hasAnswer = false) }
        poll = viewModelScope.launch { pollLoop() }
        if (_ui.value.launchpad == null) loadLaunchpad()
        area?.let { (size, scale) -> resize(size, scale) }
    }

    /** Leaving the page or the app: the poll ends and the computer's page gets its own size back. */
    fun stop() {
        poll?.cancel()
        poll = null
        resizeJob?.cancel()
        pump?.cancel()
        pump = null
        queue.clear()
        diagnostics.reset()
        _ui.update { it.copy(diagnostics = null) }
        restoreViewport()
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
        val state = read.state
        diagnostics.watch(state)
        if (state != null && original == null) original = pendingRestore ?: state.viewportWidth?.let { w -> state.viewportHeight?.let { Sz(w, it) } }
        // A lower number than the last: the computer's browser restarted at its default size.
        if (meta != null && lastSeq?.let { meta.seq < it } == true) {
            lastResize = null
            area?.let { (size, scale) -> resize(size, scale) }
        }
        if (meta != null) lastSeq = meta.seq
        _ui.update {
            val promptId = state?.prompt?.id
            it.copy(
                state = state,
                image = when {
                    state == null -> null
                    image != null && meta != null -> FrameImage(image, meta)
                    else -> it.image
                },
                connected = true,
                hasAnswer = true,
                answeredPrompts = it.answeredPrompts.filterTo(mutableSetOf()) { id -> id == promptId },
                hiddenPrompts = it.hiddenPrompts.filterTo(mutableSetOf()) { id -> id == promptId },
                // A slow computer opens the page after the call gave up: the page on screen answers the notice.
                notice = it.notice.takeUnless { n -> n == BrowserUi.Notice.OpenFailed && state != null && !state.isBlank && state.url != it.state?.url },
            )
        }
    }

    private fun loadLaunchpad() {
        viewModelScope.launch {
            val reply = line.call("browserPaneLaunchpad", JsonObject(emptyMap()), sessionId)
            val result = (reply as? AgentsReply.Answered)?.takeIf { it.accepted }?.result
            BrowserLaunchpad.of(result)?.let { found -> _ui.update { it.copy(launchpad = found) } }
        }
    }

    // MARK: Navigation

    /** Goes where the opener pointed, once per opening: a rebuilt screen stays where the person has gone since. */
    fun open(target: BrowserTarget) {
        if (target == opened) return
        opened = target
        target.tabId?.let(::selectTab) ?: target.url?.let(::navigate)
    }

    fun closed() {
        opened = null
    }

    fun navigate(address: String) {
        val url = address.trim()
        if (url.isEmpty()) return
        act("browserPaneNavigate", buildJsonObject { put("url", url) })
    }

    /** `back`, `forward`, `reload`, `proceedUnsafe` or `dismissWarning`. */
    fun navigateAction(action: String) = act("browserPaneNavigate", buildJsonObject { put("action", action) })

    fun selectTab(tabId: String) = act("browserPaneNavigate", buildJsonObject { put("action", "selectTab"); put("tabId", tabId) })

    /** Hands the page to the person (`take`) or back to the agent (`release`). */
    fun drive(action: String) = act("browserPaneDrive", buildJsonObject { put("action", action) }, BrowserUi.Notice.AnswerFailed, quietOnRefusal = true)

    /** Stops the chat's run, as the iPhone's dock does. */
    fun stopRun() {
        viewModelScope.launch { line.call("cancel", JsonObject(emptyMap()), sessionId) }
    }

    /** The model of a screenshot test starts from the picture it is given. */
    internal fun applyForTest(ui: BrowserUi) { _ui.value = ui }

    fun dismissNotice() = _ui.update { it.copy(notice = null) }

    private fun act(method: String, params: JsonObject, fallback: BrowserUi.Notice = BrowserUi.Notice.OpenFailed, quietOnRefusal: Boolean = false) {
        _ui.update { it.copy(notice = null) }
        viewModelScope.launch {
            val answer = PaneAnswer.of(line.call(method, params, sessionId))
            val notice = answer.notice(fallback)
            // A hand-over the computer refuses without a reason has nothing to say.
            if (notice != null && !(quietOnRefusal && notice == fallback)) _ui.update { it.copy(notice = notice) }
        }
    }

    // MARK: Page prompts

    /** Hides a prompt only the computer can answer, for as long as it stays open. */
    fun hide(prompt: BrowserPrompt) = _ui.update { it.copy(hiddenPrompts = it.hiddenPrompts + prompt.id) }

    /**
     * Answers [prompt]; a refusal brings it back. Credentials go into the one call and are kept nowhere:
     * not in the state, not in a log.
     */
    fun answer(prompt: BrowserPrompt, accept: Boolean, value: String? = null, index: Int? = null, username: String? = null, password: String? = null) {
        _ui.update { it.copy(answeredPrompts = it.answeredPrompts + prompt.id, notice = null) }
        val params = buildJsonObject {
            put("id", prompt.id)
            put("accept", accept)
            value?.let { put("value", it) }
            index?.let { put("index", it) }
            username?.let { put("username", it) }
            password?.let { put("password", it) }
        }
        viewModelScope.launch {
            val answer = PaneAnswer.of(line.call("browserPanePrompt", params, sessionId))
            if (answer.taken) return@launch
            _ui.update { it.copy(answeredPrompts = it.answeredPrompts - prompt.id, notice = answer.notice(BrowserUi.Notice.AnswerFailed)) }
        }
    }

    // MARK: Touch and typing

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
                val answer = PaneAnswer.of(line.call("browserPaneInput", buildJsonObject { put("event", next.payload) }, sessionId))
                if (!answer.taken) answer.reason?.let { reason -> _ui.update { it.copy(notice = BrowserUi.Notice.Reason(reason)) } }
                val editable = answer.editable
                if (next is PageInput.Click && editable != null) _ui.update { it.copy(focus = PageFocus((it.focus?.seq ?: 0) + 1, editable)) }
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

    // MARK: Viewport

    /** The page area changed: after a short rest the computer's viewport follows, at the screen's scale. */
    fun resize(areaSize: Sz, screenScale: Double) {
        val scale = ViewportMapping.deviceScaleFactor(screenScale)
        area = areaSize to scale
        val target = ViewportMapping.resizeTarget(areaSize) ?: return
        val wanted = Triple(target.first, target.second, scale)
        if (wanted == lastResize || poll == null) return
        resizeJob?.cancel()
        resizeJob = viewModelScope.launch {
            delay(RESIZE_DEBOUNCE_MS)
            lastResize = wanted
            val answer = PaneAnswer.of(sendResize(target.first, target.second, scale))
            if (!answer.taken && lastResize == wanted) lastResize = null
        }
    }

    private suspend fun sendResize(width: Int, height: Int, scale: Double?): AgentsReply =
        line.call("browserPaneResize", buildJsonObject { put("width", width); put("height", height); scale?.let { put("deviceScaleFactor", it) } }, sessionId)

    /** The page the chat's browser was before this page resized it comes back, so the desktop pane is not left phone-sized. */
    override fun onCleared() = restoreViewport()

    internal fun restoreViewport() {
        val size = original
        val sent = lastResize != null
        lastResize = null
        if (!sent || size == null) return
        original = null
        pendingRestore = size
        restoreScope.launch {
            if (PaneAnswer.of(sendResize(size.width.toInt(), size.height.toInt(), null)).taken && pendingRestore == size) pendingRestore = null
        }
    }

    private companion object {
        /** @provenance contract: the frame route holds a request at most 5000 ms; the iPhone client asks for 1000. */
        const val FRAME_WAIT_MS = 1_000
        /** @provenance design: lets a keyboard or rotation animation settle before the page is resized. */
        const val RESIZE_DEBOUNCE_MS = 150L
    }
}
