package app.mokun.client

import app.mokun.client.api.ActionReply
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.ReconnectPolicy
import app.mokun.client.net.DeviceToken
import app.mokun.client.pairing.PairingClient
import app.mokun.client.pairing.PairingResult
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.kit.link.PairingPayload
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayReply
import java.util.concurrent.CopyOnWriteArrayList
import java.util.logging.Handler
import java.util.logging.Level
import java.util.logging.LogRecord
import java.util.logging.Logger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.first

class TokenSecrecyTest {
    private val secret = FakeGateway.DEFAULT_TOKEN

    @Test
    fun `no printed form of anything that holds the token shows it`() {
        FakeGateway().start().use { gateway ->
            val http = pinned(gateway)
            val reply = blocking { actions(gateway, http).call("listSessions") }
            val paired = blocking {
                val link = "mokun-companion://pair?url=${gateway.baseUrl.toString().trimEnd('/')}&code=${FakeGateway.DEFAULT_CODE}&fp=${gateway.fingerprint}&exp=${System.currentTimeMillis() + 60_000}"
                PairingClient(headers = testHeaders).redeem(assertNotNull(PairingPayload.parse(link)), "Phone")
            }
            val printed = listOf(
                DeviceToken(secret).toString(),
                http.toString(),
                reply.toString(),
                paired.toString(),
                (paired as PairingResult.Paired).pairing.toString(),
                gateway.requests.map { it.url.toString() }.toString(),
                SavedHost("h", "Mac", "https://10.0.0.2:8790", "ab".repeat(32)).toString(),
            )
            printed.forEach { assertFalse(secret in it, "token shown in: $it") }
            assertIs<ActionReply.Answered>(reply)
        }
    }

    @Test
    fun `a whole connect, action, failure and sign-out writes the token into no log record`() {
        val records = CopyOnWriteArrayList<String>()
        val root = Logger.getLogger("")
        val previous = root.level
        val handler = object : Handler() {
            override fun publish(record: LogRecord) {
                records += listOfNotNull(record.message, record.parameters?.joinToString(), record.thrown?.stackTraceToString()).joinToString(" ")
            }

            override fun flush() = Unit

            override fun close() = Unit
        }
        root.level = Level.ALL
        root.addHandler(handler)
        try {
            FakeGateway().start().use { gateway -> Scope().use { scope ->
                gateway.onAction("sendMessage") { GatewayReply.Truncated() }
                val host = SavedHost("h", "Mac", gateway.baseUrl.toString().trimEnd('/'), gateway.fingerprint)
                val config = ConnectionConfig(Contracts.lanes, ReconnectPolicy { 0.05 }, 1, headers = testHeaders)
                val connection = CompanionConnection(host, DeviceToken(secret), scope.scope, StateStore(scope.scope), config)
                blocking {
                    connection.start()
                    connection.reach()
                    connection.actions.sendMessage("hello", sessionId = "s1")
                    connection.actions.call("revokeOwnDevice")
                }
                gateway.acceptedToken = "rotated"
                connection.stop()
            } }
        } finally {
            root.removeHandler(handler)
            root.level = previous
        }
        assertTrue(records.none { secret in it }, "token in a log record: ${records.firstOrNull { secret in it }}")
    }

    private suspend fun CompanionConnection.reach() {
        assertEquals(ConnectionState.Connected, state.first { it is ConnectionState.Connected })
    }
}
