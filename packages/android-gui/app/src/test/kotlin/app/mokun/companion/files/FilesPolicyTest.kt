package app.mokun.companion.files

import androidx.compose.ui.geometry.Offset
import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl.Companion.toHttpUrl

private val contracts = generateSequence(File("").absoluteFile) { it.parentFile }.map { File(it, "contracts") }.first { it.isDirectory }

private fun contract(name: String): JsonObject = Json.parseToJsonElement(File(contracts, name).readText()).jsonObject

class FilesPolicyTest {
    @Test
    fun `every case of the shared renderer table resolves the same here`() {
        val cases = contract("canvas-renderers.json")["cases"]!!.jsonArray
        assertTrue(cases.size > 20)
        for (case in cases) {
            val row = case.jsonObject
            val expected = (row["renderer"] as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content
            val got = CanvasRenderer.resolve(row["path"]!!.jsonPrimitive.content)?.name?.lowercase()
            assertEquals(expected, got, row["path"].toString())
        }
    }

    @Test
    fun `every extension the table lists resolves to its renderer`() {
        val extensions = contract("canvas-renderers.json")["extensions"]!!.jsonObject
        for ((renderer, list) in extensions) for (extension in (list as JsonArray)) {
            assertEquals(renderer, CanvasRenderer.resolve("a/file.${extension.jsonPrimitive.content.uppercase()}")?.name?.lowercase(), extension.toString())
        }
    }

    @Test
    fun `a viewer is chosen by what the phone can draw`() {
        assertEquals(ViewerKind.Web, ViewerKind.of("artifacts/page.html"))
        assertEquals(ViewerKind.Web, ViewerKind.of("artifacts/logo.svg"))
        assertEquals(ViewerKind.Image, ViewerKind.of("artifacts/chart.PNG"))
        assertEquals(ViewerKind.Markdown, ViewerKind.of("library/notes.md"))
        assertEquals(ViewerKind.Text, ViewerKind.of("artifacts/app.kt"))
        assertEquals(ViewerKind.Text, ViewerKind.of("artifacts/tides.ipynb"))
        assertEquals(ViewerKind.Pdf, ViewerKind.of("uploads/paper.pdf"))
        assertEquals(ViewerKind.System, ViewerKind.of("artifacts/deck.pptx"))
        assertEquals(ViewerKind.System, ViewerKind.of("artifacts/clip.mp4"))
        assertEquals(ViewerKind.System, ViewerKind.of("artifacts/archive.zip"))
        assertFalse(ViewerKind.Web.readsCopy)
        assertTrue(ViewerKind.Pdf.readsCopy)
    }

    @Test
    fun `the library hosts are exactly the computer's own list`() {
        val listed = contract("artifact-network-policy.json")["libraryHosts"]!!.jsonArray.map { it.jsonPrimitive.content }.toSet()
        assertEquals(listed, PageLibraryHosts.hosts)
        assertTrue(PageLibraryHosts.allows("https://cdn.jsdelivr.net/npm/x.js".toHttpUrl()))
        assertFalse(PageLibraryHosts.allows("http://cdn.jsdelivr.net/npm/x.js".toHttpUrl()))
        assertFalse(PageLibraryHosts.allows("https://evil.example/x.js".toHttpUrl()))
        assertFalse(PageLibraryHosts.allows("https://cdn.jsdelivr.net.evil.example/x.js".toHttpUrl()))
    }

    @Test
    fun `a library host may answer with code, styles and fonts only`() {
        assertTrue(PageLibraryHosts.mayServe("text/css; charset=utf-8"))
        assertTrue(PageLibraryHosts.mayServe("application/javascript"))
        assertTrue(PageLibraryHosts.mayServe("text/javascript"))
        assertTrue(PageLibraryHosts.mayServe("font/woff2"))
        assertFalse(PageLibraryHosts.mayServe("image/png"))
        assertFalse(PageLibraryHosts.mayServe("text/html"))
        assertFalse(PageLibraryHosts.mayServe(null))
    }

    @Test
    fun `a page route holds the chat and the file, and a page reaches only its own folder`() {
        val page = PageRoute.pageUrl("s1", "artifacts/site/index.html", version = "3")!!
        assertEquals("s1" to "artifacts/site/index.html", PageRoute.target(page))
        val prefix = PageRoute.folderPrefix(page)
        assertEquals("/s1/artifacts/site/", prefix)
        assertTrue(PageRoute.isInside("https://page.mokun.invalid/s1/artifacts/site/app.js".toHttpUrl(), prefix))
        assertFalse(PageRoute.isInside("https://page.mokun.invalid/s1/artifacts/other/app.js".toHttpUrl(), prefix))
        assertFalse(PageRoute.isInside("https://page.mokun.invalid/s1/artifacts/site/%2e%2e/secret.txt".toHttpUrl(), prefix))
        assertFalse(PageRoute.isInside("https://other.example/s1/artifacts/site/app.js".toHttpUrl(), prefix))
        assertFalse(PageRoute.isInside("http://page.mokun.invalid/s1/artifacts/site/app.js".toHttpUrl(), prefix))
        assertNull(PageRoute.pageUrl("s1", "artifacts/../../x.html"))
        assertNull(PageRoute.pageUrl("", "a.html"))
    }

    @Test
    fun `the runtime is asked for the design view and only the opened page carries its version`() {
        val opened = PageRoute.pageUrl("s1", "artifacts/site/index.html", version = "3")!!
        assertEquals(mapOf("view" to "design", "version" to "3"), PageRoute.runtimeQuery(opened, opened))
        val asset = "https://page.mokun.invalid/s1/artifacts/site/app.js?version=9&export=pdf".toHttpUrl()
        assertEquals(mapOf("view" to "design"), PageRoute.runtimeQuery(asset, opened))
    }

    @Test
    fun `a main frame shows pages and sandboxed files, never a download`() {
        assertTrue(PageHeaders.mayShow(mapOf("Content-Type" to "text/html; charset=utf-8")))
        assertTrue(PageHeaders.mayShow(mapOf("content-type" to "image/svg+xml")))
        assertTrue(PageHeaders.mayShow(mapOf("Content-Type" to "application/pdf", "Content-Security-Policy" to "default-src 'none'; sandbox")))
        assertFalse(PageHeaders.mayShow(mapOf("Content-Type" to "application/pdf")))
        assertFalse(PageHeaders.mayShow(mapOf("Content-Type" to "text/html", "Content-Disposition" to "attachment; filename=a.html")))
        assertEquals(setOf("Cache-Control", "Content-Security-Policy"), PageHeaders.forwarded(mapOf("Content-Security-Policy" to "x", "Set-Cookie" to "a=b", "Server" to "n")).keys)
        assertEquals("text/html" to "utf-8", PageHeaders.split("text/html; charset=utf-8"))
    }

    @Test
    fun `a page is shared as the computer's export and any other file as it is`() {
        assertEquals(listOf(ShareFormat.Page, ShareFormat.Pdf, ShareFormat.Picture), SharePolicy.formats("artifacts/a.html"))
        assertEquals(ShareFormat.Slides, SharePolicy.formats("artifacts/a.html", listOf("pptx")).last())
        assertEquals(listOf(ShareFormat.File), SharePolicy.formats("artifacts/chart.png"))
        assertEquals("report.pdf", SharePolicy.fileName(ShareFormat.Pdf, "report.html"))
        assertEquals("a_b.txt", SharePolicy.fileName(ShareFormat.File, "a/b.txt"))
    }

    @Test
    fun `zoom stays between one and six times and a picture cannot be dragged off screen`() {
        assertEquals(1f, ZoomLimits.clamp(0.2f))
        assertEquals(6f, ZoomLimits.clamp(40f))
        assertEquals(1f, ZoomLimits.afterDoubleTap(3f))
        assertEquals(3f, ZoomLimits.afterDoubleTap(1f))
        assertEquals(Offset(100f, 50f), ZoomLimits.clampOffset(Offset(900f, 900f), 2f, 200f, 100f))
        assertEquals(Offset.Zero, ZoomLimits.clampOffset(Offset(30f, 30f), 1f, 200f, 100f))
    }
}
