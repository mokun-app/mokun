package app.mokun.companion.graph

import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.AfterConnect
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionConfig
import app.mokun.client.connection.ConnectionState
import app.mokun.client.connection.RuntimeSurface
import app.mokun.client.net.DeviceToken
import app.mokun.client.state.StateStore
import app.mokun.client.store.SavedHost
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.chats.KeptCopy
import app.mokun.kit.outbox.OutboxQueue
import java.util.concurrent.atomic.AtomicBoolean
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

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
    private val closed = AtomicBoolean(false)

    /** Ends with [close]. */
    val life = SessionLife()

    private val passes = MutableStateFlow(0)
    private val connectPassRunning = AtomicBoolean(false)

    private val afterConnect = object : AfterConnect {
        override suspend fun refreshLists(actions: CompanionActions) {
            connectPassRunning.set(true)
            chats.refresh()
        }

        override suspend fun flushOutbox(actions: CompanionActions) {
            keeping?.flush(OutboxQueue.CHAT, actions)
        }

        override suspend fun preload(actions: CompanionActions) {
            try {
                keeping?.preload(connection, chats)
            } finally {
                connectPassRunning.set(false)
                passes.update { it + 1 }
            }
        }
    }

    val connection: CompanionConnection = CompanionConnection(
        host = host, token = token, scope = scope, store = StateStore(scope, decodeOn = Dispatchers.Default), config = makeConfig(afterConnect),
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
            host = host, token = token, scope = scope, store = StateStore(scope, decodeOn = Dispatchers.Default), config = makeConfig(codeAfterConnect(projectId)),
            surface = RuntimeSurface.Code(projectId), preferredOrigin = connection.settledOrigin,
        ).also {
            keeping?.record(it)
            keeping?.deliverWaiting(it, projectId)
        }
    }

    /** A code surface has no list of its own to read; its waiting messages go out once it is up. */
    private fun codeAfterConnect(projectId: String) = object : AfterConnect by AfterConnect.None {
        override suspend fun flushOutbox(actions: CompanionActions) {
            keeping?.flush(projectId, actions)
        }
    }

    /**
     * The connect's quiet work (lists, waiting messages, the newest chats), once: now when the computer is
     * already connected, else when the connect that is under way has done it. A computer that is switched off
     * or far away ends it early, so the phone does not stay awake for it.
     */
    suspend fun refreshQuietly() {
        val before = passes.value
        val settled = connection.state.value == ConnectionState.Connected && !connectPassRunning.get()
        connection.start()
        withTimeoutOrNull(CONNECT_PATIENCE_MS) { connection.state.first { it == ConnectionState.Connected } } ?: return
        if (settled) {
            chats.refresh()
            keeping?.flush(OutboxQueue.CHAT, connection.actions)
            keeping?.preload(connection, chats)
        } else {
            passes.first { it > before }
        }
    }

    /** Ends every connection of this computer; asking again does nothing. */
    fun close() {
        if (!closed.compareAndSet(false, true)) return
        life.end()
        keeping?.close()
        codeSurfaces.values.forEach { it.close() }
        codeSurfaces.clear()
        connection.close()
        scope.cancel()
    }

    private companion object {
        /** A computer on the same network answers well within this; the iPhone's whole background slot is about as long. @provenance design */
        const val CONNECT_PATIENCE_MS = 30_000L
    }
}
