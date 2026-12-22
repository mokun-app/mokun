package app.mokun.companion.notify

import app.mokun.client.wire.CompanionState
import app.mokun.kit.contracts.NotificationLevels.Level
import app.mokun.kit.notify.InboxRun
import app.mokun.kit.notify.Moment
import app.mokun.kit.notify.NoticePlanner
import app.mokun.kit.notify.NotifyRecord
import app.mokun.kit.notify.Snapshot
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.serialization.json.JsonObject
import kotlinx.coroutines.launch

/** What the center asks of the app around it. */
class NoticeFacts(
    val level: suspend () -> Level,
    val appIsActive: () -> Boolean,
    val displayedChat: () -> String?,
    val titleOf: (String) -> String?,
    /** Chats the list marks as runs of an automation. */
    val automationChats: () -> Set<String>,
    /** The results inbox; null when the computer did not answer. */
    val inbox: suspend () -> List<InboxRun>?,
    val now: () -> Long = System::currentTimeMillis,
)

/**
 * Turns the connection's state into notifications: the planner decides, the sink posts, the memory keeps what
 * was announced. Runs on one single-threaded scope (the app's main scope). A run that ended while the
 * connection was down is announced at the next connect from the memory of what was running (NOT-5).
 */
class NoticeCenter(
    private val sink: NoticeSink,
    private val memory: NotifyMemory,
    private val facts: NoticeFacts,
    private val scope: CoroutineScope,
) {
    private var record = NotifyRecord()
    private var previous: Snapshot? = null
    private var previousUnread: Int? = null
    private var shown: String? = null
    private var inboxJob: Job? = null
    private var recordLoaded = false

    /**
     * Starts watching [raw], the held state of one connection. An empty state (nothing delivered yet, or a
     * computer just left) is no news: it would read as every running chat having ended.
     */
    fun watch(raw: Flow<JsonObject>): Job = scope.launch {
        raw.collect { held -> if (held.isNotEmpty()) observe(CompanionState.of(held)) }
    }

    /** The connection dropped: the next frame is compared with what was running when it dropped. */
    fun connectionLost() {
        previous = null
        previousUnread = null
    }

    suspend fun observe(state: CompanionState) {
        if (!recordLoaded) {
            record = memory.load()
            recordLoaded = true
        }
        val next = StateSnapshots.of(state)
        val moment = Moment(facts.level(), facts.appIsActive(), facts.displayedChat())
        val before = previous ?: restored()
        if (before != next) {
            val plan = NoticePlanner.plan(before, next, automationIds(), moment, facts.titleOf)
            if (plan.clear.isNotEmpty()) sink.cancel(plan.clear)
            for (notice in plan.post) sink.post(notice, hidden = state.incognito == true && notice.sessionId == state.sessionId)
        }
        val ended = before.chats.any { (id, row) -> row.generating && next.chats[id]?.generating != true }
        previous = next
        saveRunning(next)
        withdrawForShownChat(moment.displayedSessionId)
        val unread = StateSnapshots.unreadOf(state.agentsStatus)
        val changed = previousUnread != null && unread != previousUnread
        val first = previousUnread == null && unread != null
        previousUnread = unread
        if (ended || changed || first) refreshInbox()
    }

    private fun restored(): Snapshot = Snapshot(chats = record.running.associateWith { app.mokun.kit.notify.ChatRow(generating = true) })

    private fun automationIds(): Set<String> = NoticePlanner.runChatIds(facts.automationChats(), inboxIds)

    private var inboxIds: Set<String> = emptySet()

    private fun refreshInbox() {
        inboxJob?.cancel()
        inboxJob = scope.launch {
            val runs = facts.inbox() ?: return@launch
            inboxIds = runs.map { it.sessionId }.toSet()
            if (!record.baselined) {
                record = record.copy(baselined = true, notified = NoticePlanner.remember(record.notified, runs.map { it.sessionId }))
                memory.save(record)
                return@launch
            }
            val since = (facts.now() - NoticePlanner.LOOKBACK_MS).toDouble()
            val notices = NoticePlanner.automationNotices(runs, record.notified.toSet(), since, Moment(facts.level(), facts.appIsActive(), facts.displayedChat()))
            record = record.copy(notified = NoticePlanner.remember(record.notified, runs.filter { it.endedAt != null }.map { it.sessionId }))
            memory.save(record)
            for (notice in notices) sink.post(notice, hidden = false)
        }
    }

    private suspend fun saveRunning(snapshot: Snapshot) {
        val running = snapshot.chats.filterValues { it.generating }.keys.sorted()
        if (running == record.running) return
        record = record.copy(running = running)
        memory.save(record)
    }

    /** The person looks at a chat: whatever was posted for it is answered by that. */
    private fun withdrawForShownChat(displayed: String?) {
        if (displayed == shown) return
        shown = displayed
        if (displayed == null) return
        sink.cancel(listOf(NoticePlanner.runId(displayed), NoticePlanner.waitingId(displayed), NoticePlanner.askId(displayed, "permission"), NoticePlanner.askId(displayed, "input")))
    }
}
