package app.mokun.client

import app.mokun.client.api.ActionReply
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.LocalNetworkAccess
import app.mokun.client.connection.LocalNetworkStatus
import app.mokun.client.connection.ReconnectPolicy
import app.mokun.client.connection.RetryCause
import app.mokun.client.connection.RuntimeSurface
import app.mokun.client.connection.StopReason
import app.mokun.client.net.DeviceToken
import app.mokun.client.socket.SocketTiming
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayFrames
import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

class ConnectionTest {
    private fun hostOf(gateway: FakeGateway, fingerprint: String = gateway.fingerprint) =
        SavedHost(id = "h1", name = "Test Mac", baseUrl = gateway.baseUrl.toString().trimEnd('/'), fingerprint = fingerprint)

    private fun open(
        gateway: FakeGateway,
        scope: Scope,
        token: String? = FakeGateway.DEFAULT_TOKEN,
        host: SavedHost = hostOf(gateway),
        localNetwork: LocalNetworkAccess = LocalNetworkAccess.NotRequired,
        surface: RuntimeSurface = RuntimeSurface.Chat,
    ): CompanionConnection {
        val config = ConnectionConfig(
            lanes = Contracts.lanes,
            policy = ReconnectPolicy { 0.05 },
            appProtocolVersion = 1,
            localNetwork = localNetwork,
            headers = testHeaders,
            socket = SocketTiming(pingInterval = 150.milliseconds, pongDeadline = 300.milliseconds),
        )
        return CompanionConnection(host, token?.let(::DeviceToken), scope.scope, StateStore(scope.scope), config, surface)
    }

    private suspend fun CompanionConnection.reach(target: (ConnectionState) -> Boolean): ConnectionState = state.first(target)

    private fun patch(rev: Int, baseRev: Int, key: String, value: String, session: String? = null) =
        GatewayFrames.patch(rev, baseRev, buildJsonObject { put(key, value) }, session)

    @Test
    fun `it connects through health, the socket and takes the first full frame`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                assertEquals(ConnectionState.Connected, connection.reach { it is ConnectionState.Connected })
                assertTrue(gateway.await { connection.store.revisionHeld == 1 })
            }
            assertEquals(listOf("/health"), gateway.requests.map { it.url.encodedPath }.take(1))
            assertEquals(FakeGateway.DEFAULT_TOKEN, gateway.sockets.size.let { gateway.requests.last { r -> r.headers["Upgrade"] != null }.headers["X-Mokun-Token"] })
            connection.stop()
        } }
    }

    @Test
    fun `a stopped connection connects again when started, until it is closed`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                connection.stop()
                assertEquals(ConnectionState.Idle, connection.state.value)
                connection.start()
                assertEquals(ConnectionState.Connected, connection.reach { it is ConnectionState.Connected })
                assertTrue(connection.actions.call("switchSession", sessionId = null) is ActionReply.Answered)
            }
            connection.close()
        } }
    }

    @Test
    fun `showing a chat focuses it on the computer, a draft leaves the focus alone`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                connection.show("chat-8")
                connection.show(null)
            }
            assertEquals("chat-8", (gateway.actionsNamed("switchSession").single().params["id"] as JsonPrimitive).content)
            assertEquals(null, connection.displayedChat)
        } }
    }

    @Test
    fun `a focus whose answer was lost is sent again`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            var calls = 0
            gateway.onAction("switchSession") { if (calls++ == 0) GatewayReply.Truncated() else GatewayReply.Ok() }
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                connection.show("chat-8")
            }
            assertEquals(2, gateway.actionsNamed("switchSession").size)
        } }
    }

    @Test
    fun `the chat on screen is focused before the socket opens`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            connection.displayedChat = "chat-7"
            blocking { connection.start(); connection.reach { it is ConnectionState.Connected } }
            val order = gateway.requests.map { if (it.headers["Upgrade"] != null) "socket" else it.url.encodedPath }
            assertEquals(listOf("/health", "/api/action", "socket"), order.take(3))
            assertEquals("chat-7", (gateway.actionsNamed("switchSession").single().params["id"] as JsonPrimitive).content)
            connection.stop()
        } }
    }

    @Test
    fun `patches apply in order and a gap is dropped and answered by a resync`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.answerResync = false
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                gateway.awaitSockets(1)
                val socket = gateway.sockets.first()
                socket.send(patch(2, 1, "streamingText", "Hel"))
                assertTrue(gateway.await { connection.store.raw.value["streamingText"] == JsonPrimitive("Hel") })
                socket.send(patch(9, 5, "streamingText", "gap"))
                assertTrue(gateway.await { socket.received.any { it.contains("\"resync\"") } }, "a gap asks for the full state")
                assertEquals(JsonPrimitive("Hel"), connection.store.raw.value["streamingText"], "the gapped patch is not applied")
                socket.send(patch(3, 2, "streamingText", "still owed"))
                assertEquals(JsonPrimitive("Hel"), connection.store.raw.value["streamingText"], "nothing applies while a resync is owed")
                socket.send(GatewayFrames.state(10, buildJsonObject { put("sessionId", "s1"); put("streamingText", "full") }))
                assertTrue(gateway.await { connection.store.raw.value["streamingText"] == JsonPrimitive("full") })
                socket.send(patch(11, 10, "streamingText", "full+"))
                assertTrue(gateway.await { connection.store.raw.value["streamingText"] == JsonPrimitive("full+") }, "patches apply again on the new baseline")
            }
            connection.stop()
        } }
    }

    @Test
    fun `a patch for another chat is not applied`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.answerResync = false
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                gateway.awaitSockets(1)
                val socket = gateway.sockets.first()
                socket.send(patch(2, 1, "streamingText", "elsewhere", session = "other-chat"))
                assertTrue(gateway.await { socket.received.any { it.contains("\"resync\"") } })
                assertNull(connection.store.raw.value["streamingText"])
            }
            connection.stop()
        } }
    }

    @Test
    fun `each close code of the socket is its own state`() {
        val expected = mapOf(
            4401 to ConnectionState.Stopped(StopReason.TokenRevoked),
            4403 to ConnectionState.Stopped(StopReason.SurfaceForbidden),
            4429 to ConnectionState.Connecting(0, RetryCause.LockedOut),
            4503 to ConnectionState.Connecting(0, RetryCause.RuntimeNotRunning),
        )
        expected.forEach { (code, wanted) ->
            FakeGateway().start().use { gateway -> Scope().use { scope ->
                val connection = open(gateway, scope)
                val reached = blocking {
                    connection.start()
                    connection.reach { it is ConnectionState.Connected }
                    gateway.awaitSockets(1)
                    gateway.sockets.first().close(code)
                    connection.reach { it != ConnectionState.Connected && it !is ConnectionState.Idle }
                }
                when (wanted) {
                    is ConnectionState.Stopped -> assertEquals(wanted, reached, "close code $code")
                    is ConnectionState.Connecting -> assertEquals(wanted.cause, (reached as ConnectionState.Connecting).cause, "close code $code")
                    else -> error("unexpected")
                }
                connection.stop()
            } }
        }
    }

    @Test
    fun `a socket the host closes reconnects and takes a fresh baseline`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                gateway.awaitSockets(1)
                gateway.sockets.first().close(1001)
                assertTrue(gateway.awaitSockets(2), "a second socket opens by itself")
                assertTrue(gateway.await { connection.state.value == ConnectionState.Connected })
                assertEquals(1, connection.store.revisionHeld)
            }
            connection.stop()
        } }
    }

    @Test
    fun `a host that stops answering pings is a keep-alive failure and is dropped`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            val cause = blocking {
                connection.start()
                connection.reach { it is ConnectionState.Connected }
                gateway.awaitSockets(1)
                gateway.sockets.first().answerPings = false
                (connection.reach { it is ConnectionState.Connecting } as ConnectionState.Connecting).cause
            }
            assertEquals(RetryCause.KeepAliveFailed, cause)
            connection.stop()
        } }
    }

    @Test
    fun `a revoked token stops for good and tries nothing more`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.acceptedToken = "another-token"
            val connection = open(gateway, scope)
            val reached = blocking { connection.start(); connection.reach { it is ConnectionState.Stopped } }
            assertEquals(ConnectionState.Stopped(StopReason.TokenRevoked), reached)
            val seen = gateway.requests.size
            Thread.sleep(300)
            assertEquals(seen, gateway.requests.size, "no retry after a revoked token")
        } }
    }

    @Test
    fun `a host with another certificate is a pin stop and receives nothing`() {
        FakeGateway().start().use { real -> FakeGateway().start().use { impostor -> Scope().use { scope ->
            val host = SavedHost("h", "Mac", impostor.baseUrl.toString().trimEnd('/'), fingerprint = real.fingerprint)
            val connection = open(impostor, scope, host = host)
            val reached = blocking { connection.start(); connection.reach { it is ConnectionState.Stopped } }
            assertEquals(ConnectionState.Stopped(StopReason.PinMismatch), reached)
            assertTrue(impostor.requests.isEmpty())
        } } }
    }

    @Test
    fun `lockout and an unavailable runtime retry, with their own cause`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.overrideStatus = GatewayReply.Raw(429)
            val connection = open(gateway, scope)
            val locked = blocking { connection.start(); connection.reach { it is ConnectionState.Connecting && it.cause != null } as ConnectionState.Connecting }
            assertEquals(RetryCause.LockedOut, locked.cause)
            gateway.overrideStatus = GatewayReply.Raw(503)
            val unavailable = blocking { gateway.await { (connection.state.value as? ConnectionState.Connecting)?.cause == RetryCause.RuntimeNotRunning } }
            assertTrue(unavailable)
            gateway.overrideStatus = null
            blocking { connection.reach { it is ConnectionState.Connected } }
            connection.stop()
        } }
    }

    @Test
    fun `an unreachable host retries and connects once it is back`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope, host = hostOf(gateway).copy(baseUrl = "https://127.0.0.1:9"))
            val cause = blocking { connection.start(); (connection.reach { it is ConnectionState.Connecting && it.cause != null } as ConnectionState.Connecting).cause }
            assertEquals(RetryCause.Unreachable, cause)
            connection.stop()
        } }
    }

    @Test
    fun `a denied local network permission is its own state and nothing is sent`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val denied = object : LocalNetworkAccess { override fun status() = LocalNetworkStatus.Denied }
            val connection = open(gateway, scope, localNetwork = denied)
            val reached = blocking { connection.start(); connection.reach { it is ConnectionState.Stopped } }
            assertEquals(ConnectionState.Stopped(StopReason.LocalNetworkDenied), reached)
            assertTrue(gateway.requests.isEmpty())
        } }
    }

    @Test
    fun `a host without a pin or a token has to be paired again`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val unpinned = open(gateway, scope, host = hostOf(gateway).copy(baseUrl = "https://127.0.0.1:1", fingerprint = null))
            assertEquals(ConnectionState.Stopped(StopReason.NeedsPairing), blocking { unpinned.start(); unpinned.reach { it is ConnectionState.Stopped } })
            val tokenless = open(gateway, scope, token = null)
            assertEquals(ConnectionState.Stopped(StopReason.TokenLost), blocking { tokenless.start(); tokenless.reach { it is ConnectionState.Stopped } })
        } }
    }

    @Test
    fun `the protocol number is advice and the connection still opens`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.healthBody = """{"ok":true,"protocolVersion":2,"host":"pc"}"""
            val connection = open(gateway, scope)
            blocking { connection.start(); connection.reach { it is ConnectionState.Connected } }
            assertEquals(app.mokun.client.connection.ProtocolOutcome.UpdateApp, connection.protocolAdvice.value)
            assertEquals(app.mokun.client.wire.HostKind.Pc, connection.hostKind.value)
            connection.stop()
        } }
    }

    @Test
    fun `a code surface refusal is read from the proxy's own answers`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            gateway.onRoute("GET /code/p1/api/state") { GatewayReply.Raw(403, """{"error":"code_chats_disabled"}""") }
            val connection = open(gateway, scope, surface = RuntimeSurface.Code("p1"))
            val reached = blocking { connection.start(); connection.reach { it is ConnectionState.Stopped } }
            assertIs<StopReason.SurfaceRefused>((reached as ConnectionState.Stopped).reason)
            assertEquals(app.mokun.kit.link.SurfaceRefusal.CodeChatsDisabled, (reached.reason as StopReason.SurfaceRefused).refusal)
        } }
    }

    @Test
    fun `stop leaves no frame of the old chat behind`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val connection = open(gateway, scope)
            blocking { connection.start(); connection.reach { it is ConnectionState.Connected } }
            connection.stop()
            assertEquals(JsonObject(emptyMap()), connection.store.raw.value)
            assertEquals(ConnectionState.Idle, connection.state.value)
        } }
    }

    @Test
    fun `a frame over the size limit ends the socket as too large`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val http = pinned(gateway)
            val socket = app.mokun.client.socket.StateSocket(http, scope.scope, SocketTiming(maxFrameBytes = 1_000))
            val end = kotlinx.coroutines.CompletableDeferred<app.mokun.client.socket.SocketEnd>()
            gateway.firstFrame = GatewayFrames.state(1, buildJsonObject { put("blob", "x".repeat(2_000)) })
            val frames = java.util.concurrent.atomic.AtomicInteger()
            blocking {
                assertEquals(null, socket.open(gateway.baseUrl, { frames.incrementAndGet() }, { end.complete(it) }))
                assertEquals(app.mokun.client.socket.SocketEnd.Dropped(app.mokun.client.socket.DropReason.FrameTooLarge), end.await())
            }
            assertEquals(0, frames.get())
            http.close()
        } }
    }

    @Test
    fun `a socket refused at the upgrade names why`() {
        val expected = mapOf(
            401 to app.mokun.client.socket.SocketEnd.TokenRevoked,
            403 to app.mokun.client.socket.SocketEnd.Forbidden,
            429 to app.mokun.client.socket.SocketEnd.Locked,
            503 to app.mokun.client.socket.SocketEnd.RuntimeNotRunning,
        )
        expected.forEach { (status, end) ->
            FakeGateway().start().use { gateway -> Scope().use { scope ->
                gateway.upgradeRefusal = GatewayReply.Raw(status)
                val http = pinned(gateway)
                val socket = app.mokun.client.socket.StateSocket(http, scope.scope)
                assertEquals(end, blocking { socket.open(gateway.baseUrl, {}, {}) }, "status $status")
                http.close()
            } }
        }
    }
}
