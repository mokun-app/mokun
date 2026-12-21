package app.mokun.client

import app.mokun.client.api.ActionReply
import app.mokun.client.api.AnswerKind
import app.mokun.client.api.CompanionRoutes
import app.mokun.client.net.HttpOutcome
import app.mokun.client.net.NoAnswerCause
import app.mokun.client.net.PinnedHttp
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import java.util.concurrent.Callable
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.runBlocking
import okhttp3.Call
import okhttp3.EventListener
import okhttp3.HttpUrl.Companion.toHttpUrl

class TransportTest {
    private fun health(gateway: FakeGateway, http: PinnedHttp) = blocking { CompanionRoutes.get(gateway.baseUrl, "health", http.api) }

    @Test
    fun `the pinned certificate is accepted although it is self-signed and has no subject alternative name`() {
        FakeGateway().start().use { gateway ->
            val answer = health(gateway, pinned(gateway))
            assertIs<HttpOutcome.Answered>(answer)
            assertEquals(200, answer.status)
        }
    }

    @Test
    fun `another certificate than the pinned one is refused before any request is sent`() {
        FakeGateway().start().use { real ->
            FakeGateway().start().use { impostor ->
                val http = PinnedHttp(real.fingerprint, { null }, testHeaders)
                val answer = blocking { CompanionRoutes.get(impostor.baseUrl, "health", http.api) }
                assertEquals(HttpOutcome.NoAnswer(NoAnswerCause.PinRejected), answer)
                assertTrue(impostor.requests.isEmpty(), "the impostor must not see a request, let alone the token")
            }
        }
    }

    @Test
    fun `a host that changes its certificate is a pin stop even on a connection that worked before`() {
        FakeGateway().start().use { first ->
            val http = pinned(first)
            assertIs<HttpOutcome.Answered>(health(first, http))
            first.close()
            FakeGateway().start().use { second ->
                val swapped = blocking { CompanionRoutes.get(second.baseUrl, "health", http.api) }
                assertEquals(HttpOutcome.NoAnswer(NoAnswerCause.PinRejected), swapped)
            }
        }
    }

    @Test
    fun `a pin of the wrong length or case never matches`() {
        FakeGateway().start().use { gateway ->
            val upper = PinnedHttp(gateway.fingerprint.uppercase().dropLast(2), { null }, testHeaders)
            val answer = blocking { CompanionRoutes.get(gateway.baseUrl, "health", upper.api) }
            assertEquals(HttpOutcome.NoAnswer(NoAnswerCause.PinRejected), answer)
        }
    }

    @Test
    fun `a body is read off the network on the client's thread, not on the caller's`() {
        FakeGateway().start().use { gateway ->
            val readers = CopyOnWriteArraySet<Thread>()
            val client = pinned(gateway).api.newBuilder().eventListener(object : EventListener() {
                override fun responseBodyEnd(call: Call, byteCount: Long) {
                    readers += Thread.currentThread()
                }
            }).build()
            val caller = Executors.newSingleThreadExecutor()
            val callerThread = caller.submit(Callable { Thread.currentThread() }).get()
            val answer = runBlocking(caller.asCoroutineDispatcher()) { CompanionRoutes.get(gateway.baseUrl, "health", client) }
            caller.shutdown()
            assertIs<HttpOutcome.Answered>(answer)
            assertEquals(1, readers.size)
            assertFalse(callerThread in readers, "Android refuses network reads on the main thread")
        }
    }

    @Test
    fun `cleartext is refused`() {
        FakeGateway().start().use { gateway ->
            val plain = "http://127.0.0.1:${gateway.baseUrl.port}/".toHttpUrl()
            val answer = blocking { CompanionRoutes.get(plain, "health", pinned(gateway).api) }
            assertIs<HttpOutcome.NoAnswer>(answer)
            assertTrue(gateway.requests.isEmpty())
        }
    }

    @Test
    fun `every request carries the token, the locale and the time zone and never a token in the URL`() {
        FakeGateway().start().use { gateway ->
            blocking { actions(gateway, pinned(gateway)).call("listSessions") }
            val request = gateway.requests.single()
            assertEquals(FakeGateway.DEFAULT_TOKEN, request.headers["X-Mokun-Token"])
            assertEquals("de-DE", request.headers["X-Mokun-Ui-Locale"])
            assertEquals("Europe/Berlin", request.headers["X-Mokun-Time-Zone"])
            assertFalse(request.url.toString().contains(FakeGateway.DEFAULT_TOKEN))
        }
    }

    @Test
    fun `an unauthorized token is told apart from a forbidden, a locked-out and an unavailable host`() {
        val expected = mapOf(
            401 to AnswerKind.Unauthorized,
            403 to AnswerKind.Forbidden,
            429 to AnswerKind.Locked,
            503 to AnswerKind.Unavailable,
        )
        FakeGateway().start().use { gateway ->
            val api = actions(gateway, pinned(gateway))
            expected.forEach { (status, kind) ->
                gateway.overrideStatus = GatewayReply.Raw(status)
                val reply = blocking { api.call("listSessions") }
                assertIs<ActionReply.Answered>(reply)
                assertEquals(kind, reply.kind, "status $status")
            }
        }
    }

    @Test
    fun `a body cut short is a truncated answer, not an empty success`() {
        FakeGateway().start().use { gateway ->
            gateway.onAction("listSessions") { GatewayReply.Truncated() }
            val reply = blocking { actions(gateway, pinned(gateway)).call("listSessions") }
            assertEquals(ActionReply.NoAnswer(NoAnswerCause.Truncated), reply)
        }
    }

    @Test
    fun `nobody listening is unreachable`() {
        val gateway = FakeGateway().start()
        val http = pinned(gateway)
        val url = gateway.baseUrl
        gateway.close()
        val answer = blocking { CompanionRoutes.get(url, "health", http.api) }
        assertEquals(HttpOutcome.NoAnswer(NoAnswerCause.Unreachable), answer)
        assertNotNull(http)
    }
}
