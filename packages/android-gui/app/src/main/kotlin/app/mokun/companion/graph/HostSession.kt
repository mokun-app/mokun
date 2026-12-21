package app.mokun.companion.graph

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
    copy: KeptCopy = KeptCopy.None,
) {
    private val scope = CoroutineScope(parent.coroutineContext + SupervisorJob(parent.coroutineContext[Job]))
    private val codeSurfaces = HashMap<String, CompanionConnection>()

    private val afterConnect = object : AfterConnect {
        override suspend fun refreshLists(actions: CompanionActions) = chats.refresh()

        override suspend fun flushOutbox(actions: CompanionActions) = Unit

        override suspend fun preload(actions: CompanionActions) = Unit
    }

    val connection: CompanionConnection = CompanionConnection(
        host = host, token = token, scope = scope, store = StateStore(scope), config = makeConfig(afterConnect),
    )

    val chats: ChatListRepository = ChatListRepository(HostCaller.over(connection.actions), copy)

    /** Starts the chat connection and keeps the list current: once connected, and on every list notice. */
    fun open() {
        scope.launch { chats.loadKept() }
        connection.sessionListNotices.onEach { chats.refresh() }.launchIn(scope)
        connection.start()
    }

    /** The connection of a repo's code runtime, made once and kept until [close]; it settles on the chat surface's origin. */
    fun codeSurface(projectId: String): CompanionConnection = codeSurfaces.getOrPut(projectId) {
        CompanionConnection(
            host = host, token = token, scope = scope, store = StateStore(scope), config = makeConfig(AfterConnect.None),
            surface = RuntimeSurface.Code(projectId), preferredOrigin = connection.settledOrigin,
        )
    }

    fun close() {
        codeSurfaces.values.forEach { it.stop() }
        codeSurfaces.clear()
        connection.stop()
        scope.cancel()
    }
}
