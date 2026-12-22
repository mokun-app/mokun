package app.mokun.companion.browser

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BrowserFrameTest {
    private fun body(head: String, image: ByteArray = byteArrayOf()): ByteArray {
        val json = head.toByteArray(Charsets.UTF_8)
        val n = json.size
        return byteArrayOf((n shr 24).toByte(), (n shr 16).toByte(), (n shr 8).toByte(), n.toByte()) + json + image
    }

    private val head = """{"frame":{"seq":7,"mime":"image/jpeg","width":390,"height":700,"url":"https://example.test/","title":"Café"},
        "state":{"url":"https://example.test/","title":"Café","loading":false,"canGoBack":true,"viewport":{"width":390,"height":700},
        "tabs":[{"id":"t1","active":true,"crashed":true}],"loadError":{"url":"x","message":"net::ERR_FAILED"},"userDriving":true}}"""

    @Test
    fun `a frame body gives its numbers, its state and exactly the image bytes`() {
        val image = byteArrayOf(0xFF.toByte(), 0xD8.toByte(), 1, 2, 3)
        val read = FrameCodec.decode(body(head, image))!!
        assertEquals(FrameMeta(7, "image/jpeg", 390, 700), read.meta)
        assertTrue(read.image!!.contentEquals(image))
        val state = read.state!!
        assertEquals(true, state.canGoBack)
        assertEquals(390.0, state.viewportWidth)
        assertEquals(1, state.tabs.size)
        assertTrue(state.activeTabCrashed)
        assertEquals("net::ERR_FAILED", state.loadError?.message)
        assertTrue(state.userDriving)
    }

    @Test
    fun `a head without a frame is a state without a picture`() {
        val read = FrameCodec.decode(body("""{"frame":null,"state":{"url":"about:blank"}}"""))!!
        assertNull(read.meta)
        assertNull(read.image)
        assertTrue(read.state!!.isBlank)
    }

    @Test
    fun `a body that is cut short or lies about its head is no answer`() {
        assertNull(FrameCodec.decode(byteArrayOf(0, 0)))
        assertNull(FrameCodec.decode(byteArrayOf(0, 0, 0, 99, 1, 2)))
        assertNull(FrameCodec.decode(body(head)), "a frame that promises a picture and has none")
        assertNull(FrameCodec.decode(body("not json", byteArrayOf(1))))
    }

    @Test
    fun `a state missing every field is quiet, and a loading blank page is not blank`() {
        assertEquals(BrowserPaneState(), BrowserPaneState.of(kotlinx.serialization.json.JsonObject(emptyMap())))
        assertEquals(false, BrowserPaneState(loading = true).isBlank)
        assertEquals(false, BrowserPaneState(loadError = BrowserLoadError("u", "x", null)).isBlank)
    }
}
