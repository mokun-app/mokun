package app.mokun.kit.browser

import app.mokun.kit.contractJson
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The shared table `contracts/browser-view.json`, the iPhone's `BrowserViewContractTests` reads the same one. */
class BrowserViewContractTest {
    private val table = contractJson("browser-view").jsonObject
    private val eps = 1e-9

    private fun JsonElement.doubles(): List<Double> = jsonArray.map { it.jsonPrimitive.double }
    private fun JsonElement?.isNull() = this == null || this is JsonNull
    private fun JsonElement.sz() = doubles().let { Sz(it[0], it[1]) }
    private fun JsonElement.rc() = doubles().let { Rc(it[0], it[1], it[2], it[3]) }
    private fun JsonElement.cases(): List<JsonObject> = jsonArray.map { it.jsonObject }
    private fun name(c: JsonObject) = c["name"]?.jsonPrimitive?.content.orEmpty()

    private fun assertRect(expected: JsonElement, actual: Rc?, label: String) {
        val want = expected.rc()
        assertNotNull(actual, label)
        assertEquals(want.x, actual.x, eps, label)
        assertEquals(want.y, actual.y, eps, label)
        assertEquals(want.width, actual.width, eps, label)
        assertEquals(want.height, actual.height, eps, label)
    }

    @Test
    fun constantsMatchTheTable() {
        assertEquals(table.getValue("tapSlop").jsonPrimitive.double, ViewportMapping.TAP_SLOP, eps)
        assertEquals(table.getValue("longPressDelaySeconds").jsonPrimitive.double, ViewportMapping.LONG_PRESS_SECONDS, eps)
        assertEquals(table.getValue("minViewportSide").jsonPrimitive.double, ViewportMapping.MIN_VIEWPORT_SIDE, eps)
        assertEquals(table.getValue("maxDeviceScale").jsonPrimitive.double, ViewportMapping.MAX_DEVICE_SCALE, eps)
        val pacing = table.getValue("pacing").jsonObject
        assertEquals(pacing.getValue("backgroundPauseMs").jsonPrimitive.long, FramePacing.BACKGROUND_PAUSE_MS)
        assertEquals(pacing.getValue("failurePauseMs").jsonPrimitive.long, FramePacing.FAILURE_PAUSE_MS)
        assertEquals(pacing.getValue("maxFailurePauseMs").jsonPrimitive.long, FramePacing.MAX_FAILURE_PAUSE_MS)
        assertEquals(table.getValue("agent").jsonObject.getValue("idleFadeMs").jsonPrimitive.long, AgentGeometry.IDLE_FADE_MS)
    }

    @Test
    fun framePacing() {
        for (c in table.getValue("pacing").jsonObject.getValue("cases").cases()) {
            val got = FramePacing.pauseMs(c.getValue("answered").jsonPrimitive.boolean, c.getValue("appActive").jsonPrimitive.boolean, c.getValue("failures").jsonPrimitive.int)
            val want = c.getValue("expectMs").takeUnless { it.isNull() }?.jsonPrimitive?.long
            assertEquals(want, got, name(c))
        }
    }

    @Test
    fun imageRect() {
        for (c in table.getValue("imageRect").cases()) {
            assertRect(c.getValue("expect"), ViewportMapping.imageRect(c.getValue("container").sz(), c.getValue("image").sz()), name(c))
        }
    }

    @Test
    fun viewportPoint() {
        for (c in table.getValue("viewportPoint").cases()) {
            val local = c.getValue("local").doubles().let { Pt(it[0], it[1]) }
            val got = ViewportMapping.viewportPoint(local, c.getValue("rect").rc(), c.getValue("viewport").sz())
            val want = c.getValue("expect")
            if (want.isNull()) assertNull(got, name(c)) else {
                assertNotNull(got, name(c))
                assertEquals(want.doubles()[0], got.x, eps, name(c))
                assertEquals(want.doubles()[1], got.y, eps, name(c))
            }
        }
    }

    @Test
    fun wheelDelta() {
        for (c in table.getValue("wheelDelta").cases()) {
            val got = ViewportMapping.wheelDelta(c.getValue("travel").sz(), c.getValue("rect").rc(), c.getValue("viewport").sz())
            assertEquals(c.getValue("expect").doubles()[0], got.width, eps, name(c))
            assertEquals(c.getValue("expect").doubles()[1], got.height, eps, name(c))
        }
    }

    @Test
    fun classifyAndResize() {
        for (c in table.getValue("classify").cases()) {
            val got = ViewportMapping.classify(c.getValue("travel").jsonPrimitive.double, c.getValue("durationSeconds").jsonPrimitive.double)
            assertEquals(c.getValue("expect").jsonPrimitive.content, got.name.replaceFirstChar { it.lowercase() }, name(c))
        }
        for (c in table.getValue("resizeTarget").cases()) {
            val got = ViewportMapping.resizeTarget(c.getValue("size").sz())
            val want = c.getValue("expect").takeUnless { it.isNull() }?.jsonArray?.map { it.jsonPrimitive.int }
            assertEquals(want?.let { it[0] to it[1] }, got, name(c))
        }
        for (c in table.getValue("deviceScale").cases()) {
            assertEquals(c.getValue("expect").jsonPrimitive.double, ViewportMapping.deviceScaleFactor(c.getValue("screenScale").jsonPrimitive.double), eps)
        }
    }

    private fun inputs(list: JsonElement): List<PageInput> = list.jsonArray.map { assertNotNull(PageInput.of(it.jsonObject)) }

    @Test
    fun queueMergesBurstsOnly() {
        for (c in table.getValue("queue").cases()) {
            val queue = PageInputQueue()
            inputs(c.getValue("inputs")).forEach(queue::enqueue)
            assertEquals(inputs(c.getValue("expect")), queue.pending, name(c))
        }
    }

    @Test
    fun payloadsReadBackAsTheInputsTheyCame() {
        for (c in table.getValue("queue").cases()) {
            for (input in inputs(c.getValue("inputs"))) assertEquals(input, PageInput.of(input.payload))
        }
    }

    @Test
    fun keyboardEdits() {
        for (c in table.getValue("editing").cases()) {
            assertEquals(inputs(c.getValue("expect")), PageInput.editing(c.getValue("old").jsonPrimitive.content, c.getValue("new").jsonPrimitive.content), c.getValue("old").jsonPrimitive.content + ">" + c.getValue("new").jsonPrimitive.content)
        }
    }

    @Test
    fun agentGeometry() {
        val agent = table.getValue("agent").jsonObject
        for (c in agent.getValue("surfaceRect").cases()) {
            val region = c.getValue("region").rc()
            val rect = c.getValue("rect").rc()
            val viewport = c.getValue("viewport").sz()
            val got = AgentGeometry.surfaceRect(region, rect, viewport)
            if (c.getValue("expect").isNull()) assertNull(got, name(c)) else assertRect(c.getValue("expect"), got, name(c))
            val tip = AgentGeometry.tip(region, rect, viewport)
            if (c.getValue("tip").isNull()) assertNull(tip, name(c)) else {
                assertNotNull(tip, name(c))
                assertEquals(c.getValue("tip").doubles()[0], tip.x, eps, name(c))
                assertEquals(c.getValue("tip").doubles()[1], tip.y, eps, name(c))
            }
        }
        for (c in agent.getValue("glide").cases()) {
            assertEquals(c.getValue("expect").jsonPrimitive.double, AgentGeometry.glideSeconds(c.getValue("distance").jsonPrimitive.double), eps)
        }
        for (c in agent.getValue("fresh").cases()) {
            fun tab(key: String) = c.getValue(key).takeUnless { it.isNull() }?.jsonPrimitive?.content
            assertEquals(c.getValue("expect").jsonPrimitive.boolean, AgentGeometry.isFresh(c.getValue("ageMs").jsonPrimitive.double, tab("tab"), tab("active")), name(c))
        }
    }

    @Test
    fun theQueueHandsOutInputsInOrder() {
        val queue = PageInputQueue()
        queue.enqueue(PageInput.Key("Enter"))
        queue.enqueue(PageInput.Click(1.0, 2.0, "left"))
        assertEquals(PageInput.Key("Enter"), queue.next())
        assertEquals(PageInput.Click(1.0, 2.0, "left"), queue.next())
        assertNull(queue.next())
        assertTrue(queue.isEmpty)
    }

    @Test
    fun aClickCarriesItsCountAndAWheelItsDeltas() {
        assertEquals("""{"kind":"click","x":4.0,"y":5.0,"button":"right","clickCount":1}""", PageInput.Click(4.0, 5.0, "right").payload.toString())
        assertEquals("""{"kind":"wheel","x":1.0,"y":2.0,"deltaX":0.0,"deltaY":-30.0}""", PageInput.Wheel(1.0, 2.0, 0.0, -30.0).payload.toString())
    }
}
