package app.mokun.companion.browser

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import java.util.Base64
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class BrowserLaunchpadTest {
    private fun launchpad(json: String) = BrowserLaunchpad.of(Json.parseToJsonElement(json) as JsonObject)!!

    @Test
    fun `servers and recent pages read leniently`() {
        val l = launchpad("""{"servers":[{"url":"http://localhost:5173/","port":5173,"startedAt":1700000000000,"favicon":"data:image/png;base64,AA=="},{"port":1},{"url":"http://localhost:3000/"}],
            "recent":[{"url":"https://docs.test/a","title":"Docs"},{"url":"https://docs.test/b"},{"title":"no url"}]}""")
        assertEquals(listOf("http://localhost:5173/", "http://localhost:3000/"), l.servers.map { it.url })
        assertEquals(BrowserLaunchpad.Server("http://localhost:5173/", 5173, 1_700_000_000_000, null, "data:image/png;base64,AA=="), l.servers[0])
        assertEquals(0, l.servers[1].port)
        assertEquals(listOf("Docs", ""), l.recent.map { it.title })
        assertTrue(launchpad("{}").isEmpty)
        assertNull(BrowserLaunchpad.of(null))
    }

    @Test
    fun `addresses are shown without scheme and trailing slash`() {
        assertEquals("localhost:5173", BrowserLaunchpad.shortAddress("http://localhost:5173/"))
        assertEquals("example.test/a/b", BrowserLaunchpad.shortAddress("https://example.test/a/b"))
        assertEquals("no-scheme", BrowserLaunchpad.shortAddress("no-scheme"))
    }

    @Test
    fun `a server line names its script and when it started, whichever the computer sent`() {
        assertEquals("dev · Started 2 min ago", BrowserLaunchpad.serverDetail("dev", "Started 2 min ago"))
        assertEquals("Started now", BrowserLaunchpad.serverDetail(null, "Started now"))
        assertEquals("dev", BrowserLaunchpad.serverDetail("dev", null))
        assertNull(BrowserLaunchpad.serverDetail("", null))
    }

    @Test
    fun `only a small raster data url is an icon`() {
        val bytes = byteArrayOf(1, 2, 3, 4)
        val b64 = Base64.getEncoder().encodeToString(bytes)
        assertTrue(BrowserFavicon.imageData("data:image/png;base64,$b64")!!.contentEquals(bytes))
        assertTrue(BrowserFavicon.imageData("DATA:IMAGE/PNG;BASE64,$b64")!!.contentEquals(bytes), "the prefix ignores case")
        assertNull(BrowserFavicon.imageData("data:image/svg+xml;base64,$b64"))
        assertNull(BrowserFavicon.imageData("https://example.test/icon.png"))
        assertNull(BrowserFavicon.imageData("data:image/png;base64,"))
        assertNull(BrowserFavicon.imageData("data:image/png;base64," + Base64.getEncoder().encodeToString(ByteArray(BrowserFavicon.MAX_BYTES + 1))))
        assertNull(BrowserFavicon.imageData(null))
    }

    @Test
    fun `host, letter and tint are stable`() {
        assertEquals("docs.test", BrowserFavicon.host("https://www.docs.test/a"))
        assertEquals("localhost", BrowserFavicon.host("http://localhost:5173/"))
        assertEquals("not a url", BrowserFavicon.host("not a url"))
        assertEquals("D", BrowserFavicon.letter("docs.test"))
        assertEquals("7", BrowserFavicon.letter("-7x.test"))
        assertEquals("#", BrowserFavicon.letter("--.."))
        assertEquals(BrowserFavicon.tintIndex("Docs.Test", 6), BrowserFavicon.tintIndex("docs.test", 6))
        assertEquals(0, BrowserFavicon.tintIndex("anything", 0))
        // FNV-1a 64 of "a" is 0xaf63dc4c8601ec8c, the same pick as on the iPhone.
        assertEquals((0xaf63dc4c8601ec8cuL % 6uL).toInt(), BrowserFavicon.tintIndex("a", 6))
    }
}
