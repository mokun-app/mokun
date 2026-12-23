package app.mokun.companion.chat.composer

import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.ConnectionState
import app.mokun.client.net.ClientHeaders
import app.mokun.client.net.DeviceToken
import app.mokun.client.net.PinnedHttp
import app.mokun.client.wire.CompanionState
import app.mokun.companion.support.TestContracts
import app.mokun.testing.FakeGateway
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonObject

/** Real sockets and real TLS against the scripted gateway: the clock is the machine's, so a test is bounded by [blocking]. */
internal fun <T> blocking(block: suspend CoroutineScope.() -> T): T = runBlocking(Dispatchers.IO) { withTimeout(30.seconds) { block() } }

/** Waits for a condition the models reach on their own threads. */
internal suspend fun eventually(what: String, condition: () -> Boolean) {
    try {
        withTimeout(10.seconds) { while (!condition()) delay(POLL_MS) }
    } catch (timeout: kotlinx.coroutines.TimeoutCancellationException) {
        error("never happened: $what")
    }
}

private const val POLL_MS = 10L

/** One chat of one computer wired to a fake gateway; the runtime's state is whatever the test sets. */
internal class ChatRig(sessionId: String? = "chat-1", draft: DraftSpec? = null, chatKey: String = sessionId ?: "draft-1") : AutoCloseable {
    val gateway = FakeGateway().start()
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    val state = MutableStateFlow(CompanionState(sessionId = sessionId))
    val connection = MutableStateFlow<ConnectionState>(ConnectionState.Connected)
    val actions: CompanionActions = CompanionActions(
        PinnedHttp(gateway.fingerprint, { DeviceToken(FakeGateway.DEFAULT_TOKEN) }, object : ClientHeaders {
            override fun uiLocale() = "en"

            override fun timeZoneId() = "Europe/Berlin"
        }),
        { gateway.baseUrl },
        TestContracts.assets.lanes,
        { sessionId },
    )
    val link = ChatLink.fixed(actions, state, connection, sessionId, draft, chatKey)
    val drafts = MemoryDraftStore()
    val unsaved = MemoryDraftStore()
    val files = MemoryDraftFiles()
    val settings = MemoryComposerSettings()

    fun deps(outbox: ComposerOutbox = ComposerOutbox.None, codec: ImageCodec = FakeCodec()) =
        ComposerDeps(drafts, files, settings, codec, outbox, newId = ids::next, unsaved = unsaved, now = { NOW })

    val ids = Ids()

    fun composer(outbox: ComposerOutbox = ComposerOutbox.None, codec: ImageCodec = FakeCodec()) = ComposerModel(scope, link, deps(outbox, codec))

    fun set(change: CompanionState.() -> CompanionState) {
        state.value = state.value.change()
    }

    fun withPending(permission: JsonObject? = null, input: JsonObject? = null) = set { copy(pendingPermission = permission, pendingUserInput = input) }

    override fun close() {
        scope.cancel()
        gateway.close()
    }

    class Ids {
        private var n = 0

        fun next(): String = "id-${++n}"
    }

    companion object {
        const val NOW = 1_700_000_000_000L
    }
}

internal class FakeCodec(var edge: Int? = 100, var location: Boolean = false, var jpeg: ByteArray? = byteArrayOf(9, 9, 9)) : ImageCodec {
    var encodes = 0

    override fun longEdge(bytes: ByteArray): Int? = edge

    override fun hasLocation(bytes: ByteArray): Boolean = location

    override fun toJpeg(bytes: ByteArray, maxEdge: Int, quality: Int): ByteArray? = jpeg.also { encodes++ }
}

internal class FakeItem(
    override val name: String,
    private val data: ByteArray = ByteArray(8) { it.toByte() },
    override val mimeType: String? = null,
    override val declaredBytes: Long? = data.size.toLong(),
) : PickedItem {
    override suspend fun read(limit: Long): ByteArray? = data
}
