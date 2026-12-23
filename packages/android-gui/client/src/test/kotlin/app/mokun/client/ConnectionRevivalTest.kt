package app.mokun.client

import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.LocalNetworkAccess
import app.mokun.client.connection.LocalNetworkStatus
import app.mokun.client.connection.NetworkSignals
import app.mokun.client.connection.ReconnectPolicy
import app.mokun.client.net.DeviceToken
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.testing.FakeGateway
import app.mokun.testing.GatewayFrames
import app.mokun.testing.GatewayReply
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** What a connection does around a stop: coming back once the cause is gone, and keeping quiet after it left. */
class ConnectionRevivalTest {
    private fun hostOf(gateway: FakeGateway) =
        SavedHost(id = "h1", name = "Test Mac", baseUrl = gateway.baseUrl.toString().trimEnd('/'), fingerprint = gateway.fingerprint)

    @Test
    fun `granting the local network permission connects on the next return to the app`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            var status = LocalNetworkStatus.Denied
            val front = MutableSharedFlow<Unit>(replay = 1)
            front.tryEmit(Unit)
            val config = ConnectionConfig(
                lanes = Contracts.lanes,
                policy = ReconnectPolicy { 0.05 },
                appProtocolVersion = 1,
                localNetwork = object : LocalNetworkAccess { override fun status() = status },
                signals = object : NetworkSignals {
                    override val foreground: Flow<Unit> = front
                    override val networkChanged: Flow<Unit> = emptyFlow()
                },
                headers = testHeaders,
            )
            val connection = CompanionConnection(hostOf(gateway), DeviceToken(FakeGateway.DEFAULT_TOKEN), scope.scope, StateStore(scope.scope), config)
            blocking {
                connection.start()
                connection.state.first { it is ConnectionState.Stopped }
                status = LocalNetworkStatus.Granted
                front.emit(Unit)
                assertEquals(ConnectionState.Connected, connection.state.first { it is ConnectionState.Connected })
            }
            connection.close()
        } }
    }

    @Test
    fun `acting on a chat another client left focuses it again, and only then`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val config = ConnectionConfig(lanes = Contracts.lanes, policy = ReconnectPolicy { 0.05 }, appProtocolVersion = 1, headers = testHeaders)
            val connection = CompanionConnection(hostOf(gateway), DeviceToken(FakeGateway.DEFAULT_TOKEN), scope.scope, StateStore(scope.scope), config)
            blocking {
                connection.start()
                connection.state.first { it is ConnectionState.Connected }
                connection.show("s1")
                assertTrue(gateway.await { connection.store.sessionId == "s1" })
                val shown = gateway.actionsNamed("switchSession").size
                connection.refocus()
                assertEquals(shown, gateway.actionsNamed("switchSession").size)
                gateway.sockets.first().send(GatewayFrames.state(20, buildJsonObject { put("sessionId", "elsewhere") }))
                assertTrue(gateway.await { connection.store.sessionId == "elsewhere" })
                connection.refocus()
                assertEquals(shown + 1, gateway.actionsNamed("switchSession").size)
            }
            connection.close()
        } }
    }

    @Test
    fun `a state read that answers after stop does not refill the store`() {
        FakeGateway().start().use { gateway -> Scope().use { scope ->
            val config = ConnectionConfig(lanes = Contracts.lanes, policy = ReconnectPolicy { 0.05 }, appProtocolVersion = 1, headers = testHeaders)
            val connection = CompanionConnection(hostOf(gateway), DeviceToken(FakeGateway.DEFAULT_TOKEN), scope.scope, StateStore(scope.scope), config)
            blocking {
                connection.start()
                connection.state.first { it is ConnectionState.Connected }
                var asked = false
                var release = false
                gateway.onRoute("GET /api/state") {
                    asked = true
                    gateway.await { release }
                    GatewayReply.Raw(200, """{"sessionId":"s1"}""")
                }
                val reading = async { connection.refreshState() }
                assertTrue(gateway.await { asked })
                connection.stop()
                release = true
                reading.await()
                assertEquals(JsonObject(emptyMap()), connection.store.raw.value)
            }
            connection.close()
        } }
    }
}
