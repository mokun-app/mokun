package app.mokun.testing

import java.net.InetAddress
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import mockwebserver3.Dispatcher
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import mockwebserver3.RecordedRequest
import mockwebserver3.SocketEffect
import okhttp3.HttpUrl
import okhttp3.tls.HandshakeCertificates
import okhttp3.tls.HeldCertificate

/**
 * A companion gateway in one process: TLS with a fresh self-signed P-256 certificate without a
 * subject alternative name (what the real gateway presents), the routes the client uses, and a
 * script a test sets per method or path.
 *
 * Defaults answer like a healthy computer: `/health`, `/api/state`, `/pair`, `OPTIONS /pair`, a
 * socket that opens on `/`, and every action `200 {"result":"ok"}`.
 */
public class FakeGateway : AutoCloseable {
    private val certificate: HeldCertificate = HeldCertificate.Builder().ecdsa256().commonName("mokun-gateway").build()
    private val server = MockWebServer()
    private val json = Json { ignoreUnknownKeys = true }
    private val actionScripts = ConcurrentHashMap<String, (ActionCall) -> GatewayReply>()
    private val routeScripts = ConcurrentHashMap<String, (RecordedRequest) -> GatewayReply>()
    private val _requests = CopyOnWriteArrayList<RecordedRequest>()
    private val _actions = CopyOnWriteArrayList<ActionCall>()
    private val _sockets = CopyOnWriteArrayList<FakeSocket>()

    /** SHA-256 of the DER certificate, lowercase hex: what a pairing link carries. */
    public val fingerprint: String = sha256Hex(certificate.certificate.encoded)

    /** The token every request must carry; `null` accepts any. */
    @Volatile public var acceptedToken: String? = DEFAULT_TOKEN

    /** The pairing code `POST /pair` accepts once; others get 401. */
    @Volatile public var pairingCode: String? = DEFAULT_CODE

    /** Answers every request with this status before any route runs: a gateway in lockout or a proxy without a runtime. */
    @Volatile public var overrideStatus: GatewayReply.Raw? = null

    @Volatile public var healthBody: String = """{"ok":true,"pid":1,"buildHash":"test","protocolVersion":1,"host":"mac"}"""

    @Volatile public var stateBody: String = """{"sessionId":"s1"}"""

    @Volatile public var stateRev: Int? = 1

    /** Answer a client's resync request with the full state; a test turns it off to look at the held state in between. */
    @Volatile public var answerResync: Boolean = true

    /** Sent to every socket as its first frame; null sends none. */
    @Volatile public var firstFrame: String? = GatewayFrames.state(1, buildJsonObject { put("sessionId", "s1") })

    /** Upgrades answer with this status instead of opening (a revoked token at the upgrade). */
    @Volatile public var upgradeRefusal: GatewayReply.Raw? = null

    public val requests: List<RecordedRequest> get() = _requests

    public val actions: List<ActionCall> get() = _actions

    public val sockets: List<FakeSocket> get() = _sockets

    public lateinit var baseUrl: HttpUrl
        private set

    public fun start(): FakeGateway {
        val tls = HandshakeCertificates.Builder().heldCertificate(certificate).build()
        server.useHttps(tls.sslSocketFactory())
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse = answer(request)
        }
        server.start(InetAddress.getByName(LOOPBACK), 0)
        baseUrl = server.url("/").newBuilder().host(LOOPBACK).build()
        return this
    }

    /** Scripts what [method] answers; the last script for a method wins. */
    public fun onAction(method: String, script: (ActionCall) -> GatewayReply) {
        actionScripts[method] = script
    }

    /** Scripts a route like `GET /api/state` (method and path joined by a space). */
    public fun onRoute(methodAndPath: String, script: (RecordedRequest) -> GatewayReply) {
        routeScripts[methodAndPath] = script
    }

    public fun actionsNamed(method: String): List<ActionCall> = _actions.filter { it.method == method }

    /** Waits until [count] sockets are open; false on timeout. */
    public fun awaitSockets(count: Int, timeoutMillis: Long = DEFAULT_WAIT): Boolean =
        await(timeoutMillis) { _sockets.size >= count }

    public fun await(timeoutMillis: Long = DEFAULT_WAIT, condition: () -> Boolean): Boolean {
        val end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(timeoutMillis)
        while (System.nanoTime() < end) {
            if (condition()) return true
            Thread.sleep(POLL_MILLIS)
        }
        return condition()
    }

    override fun close() {
        runCatching { server.close() }
    }

    internal fun socketOpened(socket: FakeSocket) {
        _sockets += socket
        firstFrame?.let(socket::send)
    }

    internal fun socketMessage(socket: FakeSocket, text: String) {
        // The resync request is a plain text frame: the default answer is the full state again.
        if (answerResync && text.contains(RESYNC)) socket.send(GatewayFrames.state(stateRev, runCatching { json.parseToJsonElement(stateBody) as JsonObject }.getOrDefault(JsonObject(emptyMap()))))
    }

    private fun answer(request: RecordedRequest): MockResponse {
        _requests += request
        overrideStatus?.let { return render(it) }
        val upgrading = request.headers["Upgrade"].equals("websocket", ignoreCase = true)
        if (request.method != "OPTIONS" && request.url.encodedPath != "/pair" && !tokenOk(request)) return render(GatewayReply.Raw(HTTP_UNAUTHORIZED))
        if (upgrading) return upgrade()
        val key = "${request.method} ${request.url.encodedPath}"
        routeScripts[key]?.let { return render(it(request)) }
        return when {
            key == "GET /health" -> render(GatewayReply.Raw(HTTP_OK, healthBody))
            key == "GET /api/state" -> render(GatewayReply.Raw(HTTP_OK, stateBody, stateRev?.let { mapOf("X-Mokun-State-Rev" to "$it") }.orEmpty()))
            key == "OPTIONS /pair" -> render(GatewayReply.Raw(HTTP_NO_CONTENT))
            key == "POST /pair" -> pair(request)
            key == "POST /api/action" -> action(request)
            else -> render(GatewayReply.Raw(HTTP_NOT_FOUND))
        }
    }

    private fun tokenOk(request: RecordedRequest): Boolean = acceptedToken?.let { it == request.headers["X-Mokun-Token"] } ?: true

    private fun upgrade(): MockResponse {
        upgradeRefusal?.let { return render(it) }
        return MockResponse.Builder().webSocketUpgrade(FakeSocket(this)).build()
    }

    private fun pair(request: RecordedRequest): MockResponse {
        val body = runCatching { json.parseToJsonElement(request.body?.utf8().orEmpty()) as JsonObject }.getOrNull()
        val code = (body?.get("code") as? JsonPrimitive)?.contentOrNull
        if (code == null || code != pairingCode) return render(GatewayReply.Raw(HTTP_UNAUTHORIZED))
        val reply = buildJsonObject {
            put("deviceId", "device-1")
            put("name", (body["name"] as? JsonPrimitive)?.contentOrNull ?: "")
            put("token", acceptedToken ?: DEFAULT_TOKEN)
        }
        return render(GatewayReply.Raw(HTTP_OK, reply.toString()))
    }

    private fun action(request: RecordedRequest): MockResponse {
        val envelope = runCatching { json.parseToJsonElement(request.body?.utf8().orEmpty()) as JsonObject }.getOrNull()
            ?: return render(GatewayReply.Raw(HTTP_BAD_REQUEST))
        val call = ActionCall(
            id = (envelope["id"] as? JsonPrimitive)?.contentOrNull,
            method = (envelope["method"] as? JsonPrimitive)?.contentOrNull.orEmpty(),
            params = envelope["params"] as? JsonObject ?: JsonObject(emptyMap()),
            sessionId = (envelope["sessionId"] as? JsonPrimitive)?.contentOrNull,
            headers = request.headers.names().associate { it.lowercase() to request.headers[it].orEmpty() },
        )
        _actions += call
        return render(actionScripts[call.method]?.invoke(call) ?: GatewayReply.Ok())
    }

    private fun render(reply: GatewayReply): MockResponse = when (reply) {
        is GatewayReply.Ok -> raw(HTTP_OK, buildJsonObject { put("result", reply.result) }.toString(), emptyMap())
        is GatewayReply.Error -> raw(
            reply.status,
            buildJsonObject { put("error", buildJsonObject { put("code", reply.code); put("message", reply.message) }) }.toString(),
            emptyMap(),
        )
        is GatewayReply.Raw -> raw(reply.status, reply.body, reply.headers)
        is GatewayReply.Truncated -> MockResponse.Builder().code(HTTP_OK)
            .addHeader("Content-Type", JSON).addHeader("Content-Length", reply.partialBody.length + TRUNCATED_MISSING)
            .body(reply.partialBody).onResponseBody(SocketEffect.ShutdownConnection).build()
        is GatewayReply.Hang -> MockResponse.Builder().code(HTTP_OK).headersDelay(reply.forMillis, TimeUnit.MILLISECONDS).body("{}").build()
    }

    private fun raw(status: Int, body: String, headers: Map<String, String>): MockResponse =
        MockResponse.Builder().code(status).addHeader("Content-Type", JSON).apply { headers.forEach { (k, v) -> addHeader(k, v) } }.body(body).build()

    public companion object {
        public const val DEFAULT_TOKEN: String = "tok-0123456789abcdef-test"
        public const val DEFAULT_CODE: String = "246810"
        private const val LOOPBACK = "127.0.0.1"
        private const val RESYNC = "\"resync\""
        private const val JSON = "application/json"
        private const val HTTP_OK = 200
        private const val HTTP_NO_CONTENT = 204
        private const val HTTP_BAD_REQUEST = 400
        private const val HTTP_UNAUTHORIZED = 401
        private const val HTTP_NOT_FOUND = 404
        private const val TRUNCATED_MISSING = 64
        private const val DEFAULT_WAIT = 5_000L
        private const val POLL_MILLIS = 10L

        public fun sha256Hex(der: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(der).joinToString("") { "%02x".format(it) }
    }
}
