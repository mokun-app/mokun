package app.mokun.companion.files

import android.graphics.Bitmap
import android.net.Uri
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import app.mokun.testing.GatewayReply
import java.io.ByteArrayOutputStream
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@org.robolectric.annotation.GraphicsMode(org.robolectric.annotation.GraphicsMode.Mode.NATIVE)
@Config(sdk = [35])
class PageClientTest {
    private val rig = FilesRig()
    private val external = mutableListOf<String>()
    private var gone = 0
    private val failed = mutableListOf<Int>()
    private val opened = PageRoute.pageUrl("s1", "artifacts/site/index.html")!!
    private val client = PageClient(rig.downloads, opened, RemoteImageLoader(OkHttpClient()), { external += it }, { gone++ }, { failed += it })
    private val web = WebView(ApplicationProvider.getApplicationContext())

    @After
    fun tearDown() = rig.close()

    private fun request(url: String, method: String = "GET", main: Boolean = false, gesture: Boolean = false, redirect: Boolean = false) = object : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(url)
        override fun isForMainFrame() = main
        override fun isRedirect() = redirect
        override fun hasGesture() = gesture
        override fun getMethod() = method
        override fun getRequestHeaders(): Map<String, String> = emptyMap()
    }

    private fun serve(ref: String, body: String, type: String, extra: Map<String, String> = emptyMap()) =
        rig.gateway.onRoute("GET /api/artifacts/s1/$ref") { GatewayReply.Raw(200, body, mapOf("Content-Type" to type) + extra) }

    private fun answer(url: String, main: Boolean = false) = client.shouldInterceptRequest(web, request(url, main = main))

    @Test
    fun `a page that did not come is reported, a missing part of it is not`() {
        val missing = android.webkit.WebResourceResponse("application/json", "utf-8", 404, "Not Found", emptyMap(), "{}".byteInputStream())
        client.onReceivedHttpError(web, request(opened.toString(), main = true), missing)
        client.onReceivedHttpError(web, request("https://page.mokun.invalid/s1/artifacts/site/app.js"), missing)
        assertEquals(listOf(404), failed)
    }

    @Test
    fun `a file inside the page's folder is served from the computer with the page view query only`() {
        serve("artifacts/site/app.js", "console.log(1)", "text/javascript", mapOf("Content-Security-Policy" to "default-src 'self'"))
        val reply = assertNotNull(answer("https://page.mokun.invalid/s1/artifacts/site/app.js?export=pdf&token=x"))
        assertEquals(200, reply.statusCode)
        assertEquals("text/javascript", reply.mimeType)
        assertEquals("console.log(1)", reply.data.readBytes().decodeToString())
        assertEquals("default-src 'self'", reply.responseHeaders["Content-Security-Policy"])
        val seen = rig.gateway.requests.single()
        assertEquals("design", seen.url.queryParameter("view"))
        assertNull(seen.url.queryParameter("export"))
        assertNull(seen.url.queryParameter("token"))
    }

    @Test
    fun `anything outside the folder, another host or another method is blocked and asks nothing`() {
        for (url in listOf(
            "https://page.mokun.invalid/s1/artifacts/other/secret.txt",
            "https://page.mokun.invalid/s2/artifacts/site/app.js",
            "https://page.mokun.invalid/s1/artifacts/site/../other/x",
            "https://evil.example/s1/artifacts/site/app.js",
            "http://cdn.jsdelivr.net/x.js",
            "file:///etc/passwd",
            "https://192.168.1.5/admin",
        )) assertEquals(403, answer(url)?.statusCode, url)
        assertEquals(403, client.shouldInterceptRequest(web, request("https://page.mokun.invalid/s1/artifacts/site/a.js", method = "POST"))?.statusCode)
        assertTrue(rig.gateway.requests.isEmpty())
    }

    @Test
    fun `a document in the main frame must be a page or sandboxed, a download is refused`() {
        serve("artifacts/site/index.html", "<p>hi</p>", "text/html")
        assertEquals(200, answer(opened.toString(), main = true)?.statusCode)
        serve("artifacts/site/index.html", "BIN", "application/zip", mapOf("Content-Disposition" to "attachment; filename=a.zip"))
        assertEquals(403, answer(opened.toString(), main = true)?.statusCode)
    }

    @Test
    fun `a redirect from the computer is not followed into the page`() {
        rig.gateway.onRoute("GET /api/artifacts/s1/artifacts/site/go.html") { GatewayReply.Raw(302, "", mapOf("Location" to "https://evil.example/")) }
        assertEquals(502, answer("https://page.mokun.invalid/s1/artifacts/site/go.html")?.statusCode)
    }

    @Test
    fun `a link in the folder loads in place, any other tapped link is handed to the host to ask about`() {
        val inside = "https://page.mokun.invalid/s1/artifacts/site/two.html"
        assertEquals(false, client.shouldOverrideUrlLoading(web, request(inside, main = true, gesture = true)))
        assertTrue(external.isEmpty())
        assertEquals(true, client.shouldOverrideUrlLoading(web, request("https://example.org/atlas", main = true, gesture = true)))
        assertEquals(listOf("https://example.org/atlas"), external)
        assertEquals(true, client.shouldOverrideUrlLoading(web, request("https://example.org/ads", main = true, gesture = false)))
        assertEquals(true, client.shouldOverrideUrlLoading(web, request("https://example.org/redirect", main = true, gesture = true, redirect = true)))
        assertEquals(1, external.size, "a navigation without a tap never reaches the person's browser")
        assertEquals(true, client.shouldOverrideUrlLoading(web, request("intent://scan#Intent;scheme=zxing;end", main = true, gesture = true)))
        assertEquals(1, external.size)
    }

    @Test
    fun `pictures are decoded no larger than the longest edge asked for and bad bytes are no picture`() {
        val big = Bitmap.createBitmap(4000, 1000, Bitmap.Config.ARGB_8888)
        val bytes = ByteArrayOutputStream().also { big.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        val decoded = assertNotNull(PictureDecoder.decode(bytes, maxEdge = 1000))
        assertTrue(maxOf(decoded.width, decoded.height) <= 1000)
        assertEquals(4, decoded.width / decoded.height)
        assertNull(PictureDecoder.decode(ByteArray(40) { 7 }))
    }

    @Test
    fun `a model's text never makes the phone fetch anything, a chat image is read from the computer, a remote one only on request`() {
        serve("artifacts/chart.png", "not a picture", "image/png")
        val images = PinnedChatImages(rig.files, RemoteImageLoader(OkHttpClient()))
        assertNull(runBlocking { images.remote("http://10.0.0.5/leak.png") }, "cleartext and local hosts are refused")
        assertNull(runBlocking { images.remote("https://192.168.1.9/leak.png") })
        assertNull(runBlocking { images.chatFile("artifacts/chart.png") }, "bytes that are no picture")
        assertEquals(1, rig.gateway.requests.size)
        assertEquals("/api/artifacts/s1/artifacts/chart.png", rig.gateway.requests.single().url.encodedPath)
    }
}
