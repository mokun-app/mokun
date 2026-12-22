package app.mokun.companion.browser

import android.graphics.Bitmap
import app.mokun.companion.automations.AgentsLine
import app.mokun.companion.automations.AgentsReply
import app.mokun.kit.browser.PageInput
import app.mokun.kit.browser.Pt
import app.mokun.kit.browser.Sz
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlinx.serialization.json.JsonPrimitive
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class BrowserViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val sent = mutableListOf<Triple<String, JsonObject, String?>>()
    private val asked = mutableListOf<Long?>()
    private val bitmap = Bitmap.createBitmap(4, 4, Bitmap.Config.ARGB_8888)
    private var reply: (String) -> AgentsReply = { AgentsReply.Answered(true, null) }
    private var next = 1L
    private var failNext = 0

    private var state = BrowserPaneState(url = "https://example.test/", viewportWidth = 400.0, viewportHeight = 800.0)
    private var stateless = false

    private val source = FrameSource { _, afterSeq, _ ->
        asked += afterSeq
        if (failNext > 0) { failNext--; return@FrameSource null }
        kotlinx.coroutines.delay(1_000)
        FrameRead(FrameMeta(next++, "image/png", 400, 800), state.takeUnless { stateless }, byteArrayOf(1))
    }

    private val bitmaps = FrameBitmaps({ 4 to 4 }, { _, _ -> bitmap })
    private val line = AgentsLine { method, params, id -> sent += Triple(method, params, id); reply(method) }

    private fun scenario(body: suspend TestScope.(BrowserViewModel) -> Unit) {
        Dispatchers.setMain(dispatcher)
        try {
            runTest(dispatcher) {
                val model = BrowserViewModel("s1", source, line, bitmaps, dispatcher, backgroundScope)
                body(model)
            }
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun `the poll acknowledges the last frame and stops when asked`() = scenario { model ->
        model.start()
        advanceTimeBy(3_500)
        assertEquals(listOf<Long?>(null, 1L, 2L), asked.take(3))
        assertEquals(3L, model.ui.value.image?.meta?.seq)
        model.stop()
        val before = asked.size
        advanceTimeBy(10_000)
        assertEquals(before, asked.size)
    }

    @Test
    fun `failed polls back off and the page says it is not connected, then recovers`() = scenario { model ->
        failNext = 3
        model.start()
        advanceTimeBy(100)
        assertEquals(false, model.ui.value.connected)
        advanceTimeBy(250 + 500 + 1_000 + 1_100)
        assertEquals(true, model.ui.value.connected)
        assertTrue(asked.size >= 4)
        model.stop()
    }

    @Test
    fun `a tap is a click at the page point under the finger`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.tap(Pt(200.0, 400.0), Sz(400.0, 800.0))
        runCurrent()
        model.stop()
        val call = sent.first { it.first == "browserPaneInput" }
        assertEquals("s1", call.third)
        val event = call.second["event"] as JsonObject
        assertEquals(PageInput.Click(200.0, 400.0, "left"), PageInput.of(event))
    }

    @Test
    fun `a long press is a right click and a tap beside the picture sends nothing`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.longPress(Pt(10.0, 10.0), Sz(400.0, 800.0))
        model.tap(Pt(10.0, 900.0), Sz(400.0, 800.0))
        runCurrent()
        model.stop()
        val inputs = sent.filter { it.first == "browserPaneInput" }
        assertEquals(1, inputs.size)
        assertEquals("right", ((inputs.single().second["event"] as JsonObject)["button"] as JsonPrimitive).content)
    }

    @Test
    fun `a pan is wheel steps with the web sign`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.pan(Pt(100.0, 300.0), Sz(0.0, -40.0), Sz(400.0, 800.0))
        runCurrent()
        model.stop()
        val wheel = PageInput.of(sent.first { it.first == "browserPaneInput" }.second["event"] as JsonObject) as PageInput.Wheel
        assertEquals(40.0, wheel.deltaY)
    }

    @Test
    fun `address and history go to the navigate method, and a refusal shows a notice`() = scenario { model ->
        model.navigate("  https://example.test/a  ")
        model.navigate("   ")
        model.navigateAction("back")
        advanceUntilIdle()
        assertEquals(2, sent.size)
        assertEquals("https://example.test/a", (sent[0].second["url"] as JsonPrimitive).content)
        assertEquals("back", (sent[1].second["action"] as JsonPrimitive).content)
        reply = { AgentsReply.Answered(false, null) }
        model.navigate("https://other.test/")
        advanceUntilIdle()
        assertEquals(BrowserUi.Notice.OpenFailed, model.ui.value.notice)
        model.dismissNotice()
        assertNull(model.ui.value.notice)
    }

    @Test
    fun `a burst of scrolling reaches the computer as fewer, summed steps in order`() = scenario { model ->
        val gate = CompletableDeferred<Unit>()
        val slow = AgentsLine { method, params, id -> sent += Triple(method, params, id); gate.await(); AgentsReply.Answered(true, null) }
        val m = BrowserViewModel("s1", source, slow, bitmaps, dispatcher, backgroundScope)
        m.send(PageInput.Wheel(1.0, 1.0, 0.0, 10.0))
        advanceUntilIdle()
        m.send(PageInput.Wheel(1.0, 1.0, 0.0, 10.0))
        m.send(PageInput.Wheel(1.0, 1.0, 0.0, 10.0))
        gate.complete(Unit)
        advanceUntilIdle()
        val deltas = sent.map { ((it.second["event"] as JsonObject)["deltaY"] as JsonPrimitive).content.toDouble() }
        assertEquals(listOf(10.0, 20.0), deltas)
    }

    @Test
    fun `the viewport follows the area after a rest, once, and comes back when the page closes`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.resize(Sz(300.0, 500.0), 2.625)
        model.resize(Sz(310.0, 500.0), 2.625)
        advanceTimeBy(200)
        val resizes = sent.filter { it.first == "browserPaneResize" }
        assertEquals(1, resizes.size)
        assertEquals("310", (resizes.single().second["width"] as JsonPrimitive).content)
        assertEquals("2.0", (resizes.single().second["deviceScaleFactor"] as JsonPrimitive).content)
        model.resize(Sz(310.0, 500.0), 2.625)
        advanceTimeBy(500)
        assertEquals(1, sent.count { it.first == "browserPaneResize" })
        model.stop()
        model.restoreViewport()
        runCurrent()
        val last = sent.last { it.first == "browserPaneResize" }
        assertEquals("400", (last.second["width"] as JsonPrimitive).content)
    }

    private fun prompt() = BrowserPrompt("p1", "example.test", BrowserPrompt.Kind.Dialog("confirm", "Sure?", ""))

    private fun params(method: String) = sent.filter { it.first == method }.map { it.second }

    @Test
    fun `an answer goes out once, hides the prompt, and a refusal brings it back with the computer's reason`() = scenario { model ->
        state = state.copy(prompt = prompt())
        model.start()
        advanceTimeBy(1_100)
        assertEquals("p1", model.ui.value.prompt?.id)
        reply = { AgentsReply.Answered(false, buildJsonObject { put("success", false); put("reason", "The page is gone.") }) }
        model.answer(prompt(), accept = true, value = "yes")
        runCurrent()
        val call = params("browserPanePrompt").single()
        assertEquals("p1", (call["id"] as JsonPrimitive).content)
        assertEquals("true", (call["accept"] as JsonPrimitive).content)
        assertEquals("yes", (call["value"] as JsonPrimitive).content)
        assertEquals("p1", model.ui.value.prompt?.id, "refused: the prompt is back")
        assertEquals(BrowserUi.Notice.Reason("The page is gone."), model.ui.value.notice)
        reply = { AgentsReply.Answered(true, buildJsonObject { put("success", true) }) }
        model.answer(prompt(), accept = false)
        runCurrent()
        assertNull(model.ui.value.prompt, "taken: it stays hidden until the computer drops it")
        model.stop()
    }

    @Test
    fun `credentials go into the one call and are in no state afterwards`() = scenario { model ->
        state = state.copy(prompt = BrowserPrompt("a1", "staging.test", BrowserPrompt.Kind.Auth("Staging")))
        model.start()
        advanceTimeBy(1_100)
        model.answer(model.ui.value.prompt!!, accept = true, username = "ada", password = "s3cret-pass")
        runCurrent()
        val call = params("browserPanePrompt").single()
        assertEquals("s3cret-pass", (call["password"] as JsonPrimitive).content)
        val kept = model.ui.value.toString() + model.ui.value.answeredPrompts + model.ui.value.hiddenPrompts
        assertTrue("s3cret-pass" !in kept && "ada" !in kept, "nothing of the credentials stays in the page state")
        model.stop()
    }

    @Test
    fun `an answered prompt is forgotten once the computer drops it, so the next one shows`() = scenario { model ->
        state = state.copy(prompt = prompt())
        model.start()
        advanceTimeBy(1_100)
        model.answer(prompt(), accept = true)
        runCurrent()
        state = state.copy(prompt = null)
        advanceTimeBy(1_100)
        assertTrue(model.ui.value.answeredPrompts.isEmpty())
        state = state.copy(prompt = prompt())
        advanceTimeBy(1_100)
        assertEquals("p1", model.ui.value.prompt?.id)
        model.hide(prompt())
        assertNull(model.ui.value.prompt)
        model.stop()
    }

    @Test
    fun `take, resume, stop and a tab go to the computer's own methods`() = scenario { model ->
        model.drive("take")
        model.drive("release")
        model.stopRun()
        model.selectTab("t2")
        model.navigateAction("proceedUnsafe")
        runCurrent()
        assertEquals(listOf("take", "release"), params("browserPaneDrive").map { (it["action"] as JsonPrimitive).content })
        assertEquals(1, sent.count { it.first == "cancel" })
        val tab = params("browserPaneNavigate")
        assertEquals("selectTab", (tab[0]["action"] as JsonPrimitive).content)
        assertEquals("t2", (tab[0]["tabId"] as JsonPrimitive).content)
        assertEquals("proceedUnsafe", (tab[1]["action"] as JsonPrimitive).content)
    }

    @Test
    fun `a refused hand-over without a reason says nothing, with one it says it`() = scenario { model ->
        reply = { AgentsReply.Answered(false, null) }
        model.drive("take")
        runCurrent()
        assertNull(model.ui.value.notice)
        reply = { AgentsReply.Answered(false, buildJsonObject { put("reason", "Nothing is running.") }) }
        model.drive("take")
        runCurrent()
        assertEquals(BrowserUi.Notice.Reason("Nothing is running."), model.ui.value.notice)
    }

    @Test
    fun `the start page is asked for once per start and read`() = scenario { model ->
        reply = { method ->
            if (method == "browserPaneLaunchpad") {
                AgentsReply.Answered(true, kotlinx.serialization.json.Json.parseToJsonElement("""{"servers":[{"url":"http://localhost:5173/","port":5173}],"recent":[]}""") as JsonObject)
            } else {
                AgentsReply.Answered(true, null)
            }
        }
        model.start()
        advanceTimeBy(1_100)
        assertEquals(listOf("http://localhost:5173/"), model.ui.value.launchpad?.servers?.map { it.url })
        model.stop()
        model.start()
        advanceTimeBy(1_100)
        assertEquals(1, sent.count { it.first == "browserPaneLaunchpad" })
        model.stop()
    }

    @Test
    fun `the log counts are asked when the log moved, not with every picture, and the cursor is passed on`() = scenario { model ->
        reply = { method ->
            if (method == "browserPaneDevtools") {
                AgentsReply.Answered(true, kotlinx.serialization.json.Json.parseToJsonElement("""{"success":true,"cursor":"c1","console":{"counts":{"error":2}},"network":{"counts":{"failed":0}}}""") as JsonObject)
            } else {
                AgentsReply.Answered(true, null)
            }
        }
        state = state.copy(tabs = listOf(BrowserTab("t1", "", "", active = true, crashed = false, favicon = null)), logRevision = 1)
        model.start()
        advanceTimeBy(3_500)
        assertEquals(1, sent.count { it.first == "browserPaneDevtools" })
        assertEquals(BrowserDiagnostics(2, 0), model.ui.value.diagnostics)
        state = state.copy(logRevision = 2)
        advanceTimeBy(1_100)
        val second = params("browserPaneDevtools")[1]
        assertEquals("c1", (second["cursor"] as JsonPrimitive).content)
        assertEquals("t1", (second["tabId"] as JsonPrimitive).content)
        model.stop()
        assertNull(model.ui.value.diagnostics, "leaving the page forgets them")
    }

    @Test
    fun `a click that lands in a text field raises the keyboard, one elsewhere drops it`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        reply = { method -> AgentsReply.Answered(true, buildJsonObject { put("success", true); if (method == "browserPaneInput") put("editable", true) }) }
        model.tap(Pt(200.0, 400.0), Sz(400.0, 800.0))
        runCurrent()
        assertEquals(PageFocus(1, true), model.ui.value.focus)
        model.tap(Pt(100.0, 100.0), Sz(400.0, 800.0))
        runCurrent()
        assertEquals(PageFocus(2, true), model.ui.value.focus, "another field is a change too")
        reply = { AgentsReply.Answered(true, buildJsonObject { put("success", true); put("editable", false) }) }
        model.tap(Pt(100.0, 100.0), Sz(400.0, 800.0))
        runCurrent()
        assertEquals(PageFocus(3, false), model.ui.value.focus)
        model.stop()
    }

    @Test
    fun `a refused input shows the computer's reason`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        reply = { AgentsReply.Answered(false, buildJsonObject { put("success", false); put("error", "The page is busy.") }) }
        model.send(PageInput.Key("Enter"))
        runCurrent()
        assertEquals(BrowserUi.Notice.Reason("The page is busy."), model.ui.value.notice)
        model.stop()
    }

    @Test
    fun `leaving puts the computer's size back, and a restore it did not take is still the original next time`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.resize(Sz(300.0, 500.0), 2.0)
        advanceTimeBy(200)
        reply = { AgentsReply.Answered(false, null) }
        model.stop()
        runCurrent()
        val restore = params("browserPaneResize").last()
        assertEquals("400", (restore["width"] as JsonPrimitive).content)
        assertTrue("deviceScaleFactor" !in restore)
        // The pane still shows the phone's size when the page opens again.
        state = state.copy(viewportWidth = 300.0, viewportHeight = 500.0)
        reply = { AgentsReply.Answered(true, null) }
        model.start()
        advanceTimeBy(1_100)
        model.resize(Sz(310.0, 500.0), 2.0)
        advanceTimeBy(200)
        model.stop()
        runCurrent()
        assertEquals("400", (params("browserPaneResize").last()["width"] as JsonPrimitive).content)
    }

    @Test
    fun `no pane on the computer clears the picture but still counts as an answer`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        assertTrue(model.ui.value.image != null)
        stateless = true
        advanceTimeBy(1_100)
        assertNull(model.ui.value.state)
        assertNull(model.ui.value.image)
        assertTrue(model.ui.value.hasAnswer)
        model.stop()
    }

    @Test
    fun `a target is opened once per opening of the page`() = scenario { model ->
        val target = BrowserTarget(url = "http://localhost:5173/", tabId = "t2")
        model.open(target)
        model.open(target)
        runCurrent()
        assertEquals(listOf("selectTab"), sent.map { it.second["action"]?.let { a -> (a as JsonPrimitive).content } })
        model.closed()
        model.open(target)
        model.open(BrowserTarget(url = "http://localhost:4000/"))
        model.open(BrowserTarget())
        runCurrent()
        assertEquals(3, sent.size)
        assertEquals("http://localhost:4000/", (sent.last().second["url"] as JsonPrimitive).content)
    }

    @Test
    fun `a browser that started over is given the phone's size again`() = scenario { model ->
        model.start()
        model.resize(Sz(390.0, 700.0), 3.0)
        advanceTimeBy(2_500)
        assertEquals(1, sent.count { it.first == "browserPaneResize" })
        next = 1L
        advanceTimeBy(2_500)
        assertEquals(2, sent.count { it.first == "browserPaneResize" })
        model.stop()
    }
}
