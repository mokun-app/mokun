package app.mokun.client

import app.mokun.client.api.CompanionDownloads
import app.mokun.client.api.Fetched
import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import java.io.File
import java.nio.file.Files
import java.util.concurrent.Callable
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import okhttp3.Call
import okhttp3.EventListener

class DownloadsTest {
    private fun downloads(gateway: FakeGateway, http: PinnedHttp = pinned(gateway), base: okhttp3.OkHttpClient = http.stream) =
        CompanionDownloads(http, { gateway.baseUrl }, base)

    private fun serve(gateway: FakeGateway, reply: GatewayReply) = gateway.onRoute("GET /api/artifacts/s1/artifacts/chart.png") { reply }

    @Test
    fun `a file comes whole, with the token and the locale in headers and none in the address`() {
        FakeGateway().start().use { gateway ->
            serve(gateway, GatewayReply.Raw(200, "PICTURE-BYTES", mapOf("Content-Type" to "image/png")))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            val got = blocking { downloads(gateway).bytes(url, limit = 1024) }
            assertIs<Fetched.Done<ByteArray>>(got)
            assertEquals("PICTURE-BYTES", String(got.value))
            val request = gateway.requests.single()
            assertEquals(FakeGateway.DEFAULT_TOKEN, request.headers["X-Mokun-Token"])
            assertEquals("de-DE", request.headers["X-Mokun-Ui-Locale"])
            assertFalse(request.url.toString().contains(FakeGateway.DEFAULT_TOKEN))
        }
    }

    @Test
    fun `a body over the limit is cut off and never returned`() {
        FakeGateway().start().use { gateway ->
            serve(gateway, GatewayReply.Raw(200, "x".repeat(2000)))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            val got = blocking { downloads(gateway).bytes(url, limit = 1000) }
            assertIs<Fetched.NoAnswer>(got)
            assertEquals(NoAnswerCause.TooLarge, got.cause)
        }
    }

    @Test
    fun `a refusal carries the computer's own words, a bare status when it gave none`() {
        FakeGateway().start().use { gateway ->
            serve(gateway, GatewayReply.Raw(413, """{"error":"Artifact too large (12MB)"}"""))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            val said = blocking { downloads(gateway).bytes(url, limit = 1024) }
            assertIs<Fetched.Refused>(said)
            assertEquals(413, said.status)
            assertEquals("Artifact too large (12MB)", said.message)
            serve(gateway, GatewayReply.Raw(404, "not json"))
            val bare = blocking { downloads(gateway).bytes(url, limit = 1024) }
            assertIs<Fetched.Refused>(bare)
            assertNull(bare.message)
        }
    }

    @Test
    fun `a body cut short is a truncated answer, not a file`() {
        FakeGateway().start().use { gateway ->
            serve(gateway, GatewayReply.Truncated("PART"))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            val got = blocking { downloads(gateway).bytes(url, limit = 1024) }
            assertEquals(NoAnswerCause.Truncated, (got as Fetched.NoAnswer).cause)
        }
    }

    @Test
    fun `another certificate than the pinned one gets no request`() {
        FakeGateway().start().use { real ->
            FakeGateway().start().use { impostor ->
                val http = PinnedHttp(real.fingerprint, { null }, testHeaders)
                val got = blocking { CompanionDownloads(http, { impostor.baseUrl }).bytes(CompanionDownloads(http, { impostor.baseUrl }).artifactUrl("s1", "a.png")!!, 100) }
                assertEquals(NoAnswerCause.PinRejected, (got as Fetched.NoAnswer).cause)
                assertTrue(impostor.requests.isEmpty())
            }
        }
    }

    @Test
    fun `a file is written to disk and removed again when the download does not complete`() {
        FakeGateway().start().use { gateway ->
            val folder = Files.createTempDirectory("dl").toFile().also { it.deleteOnExit() }
            val target = File(folder, "chart.png")
            serve(gateway, GatewayReply.Raw(200, "ON-DISK"))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            assertIs<Fetched.Done<File>>(blocking { downloads(gateway).toFile(url, target, limit = 1024) })
            assertEquals("ON-DISK", target.readText())
            serve(gateway, GatewayReply.Raw(200, "y".repeat(5000)))
            assertIs<Fetched.NoAnswer>(blocking { downloads(gateway).toFile(url, target, limit = 1000) })
            assertFalse(target.exists())
        }
    }

    @Test
    fun `the body is read on the client's thread and cancelling stops a download that waits`() {
        FakeGateway().start().use { gateway ->
            val readers = CopyOnWriteArraySet<Thread>()
            val http = pinned(gateway)
            val listening = http.stream.newBuilder().eventListener(object : EventListener() {
                override fun responseBodyEnd(call: Call, byteCount: Long) {
                    readers += Thread.currentThread()
                }
            }).build()
            serve(gateway, GatewayReply.Raw(200, "BODY"))
            val caller = Executors.newSingleThreadExecutor()
            val callerThread = caller.submit(Callable { Thread.currentThread() }).get()
            val url = downloads(gateway, http, listening).artifactUrl("s1", "artifacts/chart.png")!!
            val got = runBlocking(caller.asCoroutineDispatcher()) { downloads(gateway, http, listening).bytes(url, 100) }
            caller.shutdown()
            assertIs<Fetched.Done<ByteArray>>(got)
            assertFalse(callerThread in readers, "Android refuses network reads on the main thread")

            serve(gateway, GatewayReply.Hang(20_000))
            val started = System.nanoTime()
            runBlocking {
                val job = async { downloads(gateway).bytes(url, 100, deadline = 30.seconds) }
                delay(300)
                job.cancel()
                try { job.await() } catch (_: CancellationException) {}
            }
            assertTrue((System.nanoTime() - started) < 5_000_000_000L, "the call stopped with the coroutine")
        }
    }

    @Test
    fun `an artifact address escapes every segment and never climbs`() {
        FakeGateway().start().use { gateway ->
            val d = downloads(gateway)
            assertEquals(
                "/api/artifacts/s1/@fs/Users/me/my%20site/index.html",
                d.artifactUrl("s1", "@fs/Users/me/my site/index.html")!!.encodedPath,
            )
            assertNull(d.artifactUrl("s1", "artifacts/../../secret"))
            assertEquals("pdf", d.artifactUrl("s1", "a.html", mapOf("export" to "pdf"))!!.queryParameter("export"))
        }
    }

    @Test
    fun `a streamed page answer reads the body on demand and reports no answer as null`() {
        FakeGateway().start().use { gateway ->
            serve(gateway, GatewayReply.Raw(200, "<p>hi</p>", mapOf("Content-Security-Policy" to "default-src 'none'")))
            val url = downloads(gateway).artifactUrl("s1", "artifacts/chart.png")!!
            val page = runBlocking(kotlinx.coroutines.Dispatchers.IO) { downloads(gateway).openBlocking(url) }!!
            assertEquals(200, page.status)
            assertEquals("<p>hi</p>", page.body.use { String(it.readBytes()) })
            assertEquals("default-src 'none'", page.headers.entries.first { it.key.equals("content-security-policy", true) }.value)
            gateway.close()
            assertNull(runBlocking(kotlinx.coroutines.Dispatchers.IO) { downloads(gateway).openBlocking(url, 3.seconds) })
        }
    }
}
