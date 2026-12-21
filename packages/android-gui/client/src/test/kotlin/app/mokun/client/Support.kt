package app.mokun.client

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import app.mokun.client.api.CompanionActions
import app.mokun.client.api.MethodLanes
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.client.net.PinnedHttpConfig
import app.mokun.testing.FakeGateway
import java.io.File
import java.nio.file.Files
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** Real sockets and real TLS: the clock is the machine's, so a test is bounded by [blocking]. */
internal fun <T> blocking(block: suspend CoroutineScope.() -> T): T =
    runBlocking(Dispatchers.IO) { withTimeout(TEST_TIMEOUT) { block() } }

private val TEST_TIMEOUT = 30.seconds

internal object Contracts {
    private val root = File(System.getProperty("mokun.contracts") ?: error("mokun.contracts is not set"))
    val fixtures = File(System.getProperty("mokun.fixtures") ?: error("mokun.fixtures is not set"))

    fun text(name: String): String = File(root, name).readText()

    val lanes: MethodLanes by lazy {
        MethodLanes.fromContracts(text("ipc-session-scoped-methods.json"), text("ipc-control-lane-methods.json"))
    }
}

internal val testHeaders = object : ClientHeaders {
    override fun uiLocale(): String = "de-DE"

    override fun timeZoneId(): String = "Europe/Berlin"
}

internal fun pinned(gateway: FakeGateway, token: String? = FakeGateway.DEFAULT_TOKEN, config: PinnedHttpConfig = PinnedHttpConfig()): PinnedHttp =
    PinnedHttp(gateway.fingerprint, { token?.let(::DeviceToken) }, testHeaders, config)

internal fun actions(gateway: FakeGateway, http: PinnedHttp, displayed: () -> String? = { null }): CompanionActions =
    CompanionActions(http, { gateway.baseUrl }, Contracts.lanes, displayed)

internal class Scope : AutoCloseable {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun close() = scope.cancel()
}

internal fun memoryStore(scope: CoroutineScope): DataStore<Preferences> {
    val dir = Files.createTempDirectory("mokun-store").toFile().also { it.deleteOnExit() }
    return PreferenceDataStoreFactory.create(scope = scope) { File(dir, "prefs.preferences_pb") }
}
