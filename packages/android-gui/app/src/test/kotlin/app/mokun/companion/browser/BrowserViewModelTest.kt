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

    private val state = BrowserPaneState(url = "https://example.test/", viewportWidth = 400.0, viewportHeight = 800.0)

    private val source = FrameSource { _, afterSeq, _ ->
        asked += afterSeq
        if (failNext > 0) { failNext--; return@FrameSource null }
        kotlinx.coroutines.delay(1_000)
        FrameRead(FrameMeta(next++, "image/png", 400, 800), state, byteArrayOf(1))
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
        model.stop()
        advanceUntilIdle()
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
        model.stop()
        advanceUntilIdle()
        val inputs = sent.filter { it.first == "browserPaneInput" }
        assertEquals(1, inputs.size)
        assertEquals("right", ((inputs.single().second["event"] as JsonObject)["button"] as JsonPrimitive).content)
    }

    @Test
    fun `a pan is wheel steps with the web sign`() = scenario { model ->
        model.start()
        advanceTimeBy(1_100)
        model.pan(Pt(100.0, 300.0), Sz(0.0, -40.0), Sz(400.0, 800.0))
        model.stop()
        advanceUntilIdle()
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
}
