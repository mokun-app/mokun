package app.mokun.companion.projects

import app.mokun.client.api.CompanionActions
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.companion.support.TestContracts
import app.mokun.testing.FakeGateway
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** Real sockets and TLS against the scripted gateway, so a refusal is a real 403 and a dead computer is a real closed port. */
internal fun <T> blocking(block: suspend () -> T): T = runBlocking(Dispatchers.IO) { withTimeout(30.seconds) { block() } }

internal class ProjectRig(sessionId: String? = null) : AutoCloseable {
    val gateway = FakeGateway().start()
    val actions: CompanionActions = CompanionActions(
        PinnedHttp(gateway.fingerprint, { DeviceToken(FakeGateway.DEFAULT_TOKEN) }, object : ClientHeaders {
            override fun uiLocale() = "en"

            override fun timeZoneId() = "Europe/Berlin"
        }),
        { gateway.baseUrl },
        TestContracts.assets.lanes,
        { sessionId },
    )
    val line: HostLine = HostLine.over(actions)
    val calls = ProjectCalls(line)

    override fun close() = gateway.close()
}
