package app.mokun.companion.graph

import app.mokun.client.api.ActionReply
import android.content.Context
import app.mokun.client.api.CompanionActions
import app.mokun.client.connection.CompanionConnection
import app.mokun.client.connection.ConnectionState
import app.mokun.companion.chats.ChatListRepository
import app.mokun.companion.notify.NoticeCenter
import app.mokun.companion.notify.NoticeFacts
import app.mokun.companion.notify.NotifyMemory
import app.mokun.companion.notify.NotifyPreferences
import app.mokun.companion.notify.RunServiceBridge
import app.mokun.companion.notify.RunServiceController
import app.mokun.companion.notify.StateSnapshots
import app.mokun.companion.notify.SystemNoticeSink
import app.mokun.companion.notify.SystemRunNotifier
import app.mokun.companion.offline.ActionsChatReader
import app.mokun.companion.offline.HostCopy
import app.mokun.companion.offline.NetworkConditions
import app.mokun.companion.offline.OfflineCopies
import app.mokun.companion.offline.OfflinePrefetcher
import app.mokun.companion.offline.TranscriptRecorder
import app.mokun.companion.outbox.OutboxStore
import app.mokun.companion.outbox.flushOver
import app.mokun.companion.outbox.retryOver
import app.mokun.kit.outbox.OutboxQueue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put

/**
 * What the phone does for one computer besides showing it: keeps chats readable and messages waiting while
 * it is out of reach, and says when a run ends or asks while nobody looks. [HostSession] starts it with the
 * chat connection; every part runs on [scope], the session's main-thread scope.
 */
class HostKeeping(
    private val context: Context,
    private val hostId: String,
    copies: OfflineCopies,
    private val prefs: NotifyPreferences,
    private val visible: StateFlow<Boolean>,
    private val scope: CoroutineScope,
    /** A background refresh was granted: the quiet fetch may run although the app is not in front. */
    private val inRefreshWindow: () -> Boolean = { false },
) {
    val copy: HostCopy = copies.forHost(hostId)
    val outbox: OutboxStore = OutboxStore(copies.filesOf(hostId), copies.io, scope)

    /** The computer's own `notificationLevel`; null reads as everything, like the runtime's default. */
    var computerLevel: String? = null
        private set

    private val synced = MutableStateFlow<Long?>(null)

    /** When the phone last heard from the computer, an earlier start of the app included. */
    val lastSyncedAt: StateFlow<Long?> = synced.asStateFlow()
    private val memory = NotifyMemory(copies.filesOf(hostId), copies.io)
    private val network = NetworkConditions(context)
    private var runs: RunServiceController? = null
    private var chatList: ChatListRepository? = null

    fun start(connection: CompanionConnection, chats: ChatListRepository) {
        chatList = chats
        scope.launch { outbox.load() }
        scope.launch { chats.presence.collect { outbox.chatsGone(it.gone, it.listed, it.unavailable) } }
        scope.launch {
            synced.value = copy.lastSync()
            connection.lastSyncedAt.collect { at -> if (at != null) synced.value = at }
        }
        scope.launch { visible.collect { if (!it) synced.value?.let { at -> copy.markSynced(at) } } }
        record(connection)
        deliverWaiting(connection, OutboxQueue.CHAT)
        announce(connection, chats)
        holdRuns(connection, chats)
    }

    /** The session ends: nothing of it stays announced as running. */
    fun close() {
        runs?.close()
    }

    /** Keeps the chats [connection] streams readable on the phone; a code surface has its own. */
    fun record(connection: CompanionConnection) {
        val recorder = TranscriptRecorder(copy, scope)
        recorder.watch(connection.store.raw)
        scope.launch { visible.collect { if (!it) recorder.flush() } }
    }

    /** Messages that got no answer while [connection] stayed up are tried again. */
    fun deliverWaiting(connection: CompanionConnection, surface: String) {
        scope.launch { outbox.retryOver(surface, connection) }
    }

    /** The messages that waited, once their surface is up. */
    suspend fun flush(surface: String, actions: CompanionActions) {
        // Before the send, not only when the collector gets to run: a send to a deleted chat can bring it back.
        chatList?.presence?.value?.let { outbox.chatsGone(it.gone, it.listed, it.unavailable) }
        outbox.flushOver(surface, actions)
    }

    /** The quiet end of the connect order: the computer's settings the phone follows, then the newest chats. */
    suspend fun preload(connection: CompanionConnection, chats: ChatListRepository) {
        connection.actions.result("getSettings")?.let { computerLevel = (it["notificationLevel"] as? JsonPrimitive)?.contentOrNull }
        OfflinePrefetcher(ActionsChatReader(connection.actions), copy, { network.now(visible.value || inRefreshWindow()) }, { connection.displayedChat })
            .run(chats.sessions.value)
    }

    private fun announce(connection: CompanionConnection, chats: ChatListRepository) {
        val facts = NoticeFacts(
            level = { prefs.prefs.first().choice.level(computerLevel) },
            appIsActive = { visible.value },
            displayedChat = { connection.displayedChat },
            titleOf = { titleOf(chats, it) },
            automationChats = { chats.sessions.value.filter { it.origin?.isRun == true }.map { it.id }.toSet() },
            inbox = { StateSnapshots.inboxOf(connection.actions.result("listAgentInbox", INBOX)) },
        )
        val center = NoticeCenter(SystemNoticeSink(context) { hostId }, memory, facts, scope)
        center.watch(connection.store.state)
        scope.launch { connection.state.collect { if (it != ConnectionState.Connected) center.connectionLost() } }
    }

    private fun holdRuns(connection: CompanionConnection, chats: ChatListRepository) {
        val facts = RunServiceController.RunFacts(
            enabled = { prefs.prefs.first().ongoingNotice },
            appVisible = { visible.value },
            titleOf = { titleOf(chats, it) },
            endedBySystem = { RunServiceBridge.endedBySystem },
            clearEndedBySystem = RunServiceBridge::clearEndedBySystem,
        )
        val controller = RunServiceController(SystemRunNotifier(context) { hostId }, facts, scope)
        runs = controller
        controller.watch(connection.store.state)
        controller.watchLink(connection.state)
        scope.launch { visible.collect { controller.appVisibilityChanged() } }
    }

    private fun titleOf(chats: ChatListRepository, id: String): String? = chats.sessions.value.firstOrNull { it.id == id }?.title

    private suspend fun CompanionActions.result(method: String, params: JsonObject = JsonObject(emptyMap())): JsonObject? =
        ((call(method, params) as? ActionReply.Answered)?.result as? JsonObject)

    private companion object {
        /** The newest results are enough to announce; the page asks for its own. */
        val INBOX: JsonObject = buildJsonObject {
            put("filter", "all")
            put("limit", 50)
        }
    }
}
