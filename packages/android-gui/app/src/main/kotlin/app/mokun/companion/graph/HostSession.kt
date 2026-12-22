package app.mokun.companion.graph

import app.mokun.kit.outbox.OutboxQueue
import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.AfterConnect
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.RuntimeSurface
import app.mokun.client.net.DeviceToken
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.KeptCopy
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch

/**
 * Everything of one paired computer that lives while the app shows it: the chat surface's connection, the
 * chat list over it and the code surfaces opened on its repos. One per host, built by [AppGraph]; [close]
 * ends every connection of it.
 */
class HostSession(
    val host: SavedHost,
    private val token: DeviceToken?,
    private val makeConfig: (AfterConnect) -> ConnectionConfig,
    parent: CoroutineScope,
    makeKeeping: ((CoroutineScope) -> HostKeeping)? = null,
) {
    private val scope = CoroutineScope(parent.coroutineContext + SupervisorJob(parent.coroutineContext[Job]))

    /** The offline copy, the waiting messages and the notifications of this computer. */
    val keeping: HostKeeping? = makeKeeping?.invoke(scope)
    private val codeSurfaces = HashMap<String, CompanionConnection>()

    private val afterConnect = object : AfterConnect {
        override suspend fun refreshLists(actions: CompanionActions) = chats.refresh()

        override suspend fun flushOutbox(actions: CompanionActions) {
            keeping?.flush(OutboxQueue.CHAT, actions)
        }

        override suspend fun preload(actions: CompanionActions) {
            keeping?.preload(connection, chats)
        }
    }

    val connection: CompanionConnection = CompanionConnection(
        host = host, token = token, scope = scope, store = StateStore(scope), config = makeConfig(afterConnect),
    )

    val chats: ChatListRepository = ChatListRepository(HostCaller.over(connection.actions), keeping?.copy ?: KeptCopy.None)

    /** Starts the chat connection and keeps the list current: once connected, and on every list notice. */
    fun open() {
        scope.launch { chats.loadKept() }
        connection.sessionListNotices.onEach { chats.refresh() }.launchIn(scope)
        keeping?.start(connection, chats)
        connection.start()
    }

    /** The connection of a repo's code runtime, made once and kept until [close]; it settles on the chat surface's origin. */
    fun codeSurface(projectId: String): CompanionConnection = codeSurfaces.getOrPut(projectId) {
        CompanionConnection(
            host = host, token = token, scope = scope, store = StateStore(scope), config = makeConfig(codeAfterConnect(projectId)),
            surface = RuntimeSurface.Code(projectId), preferredOrigin = connection.settledOrigin,
        ).also { keeping?.record(it) }
    }

    /** A code surface has no list of its own to read; its waiting messages go out once it is up. */
    private fun codeAfterConnect(projectId: String) = object : AfterConnect by AfterConnect.None {
        override suspend fun flushOutbox(actions: CompanionActions) {
            keeping?.flush(projectId, actions)
        }
    }

    fun close() {
        codeSurfaces.values.forEach { it.stop() }
        codeSurfaces.clear()
        connection.stop()
        scope.cancel()
    }
}
