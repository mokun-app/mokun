package app.mokun.companion.outbox

import app.mokun.client.api.SendResult
import app.mokun.client.wire.Wire
import app.mokun.companion.chat.composer.ComposerOutbox
import app.mokun.companion.offline.OfflineFiles
import app.mokun.kit.offline.OfflinePaths
import app.mokun.kit.outbox.Enqueued
import app.mokun.kit.outbox.OutboxItem
import app.mokun.kit.outbox.OutboxQueue
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Sends one waiting message; the real one is `CompanionActions.sendMessage` with the item's id. */
fun interface OutboxSender {
    suspend fun send(item: OutboxItem): SendResult
}

/** Why the computer would not take a waiting message: its own sentence, or its stable code. */
data class Refusal(val reason: String?, val code: String?)

/**
 * The messages typed while the computer was out of reach, for one computer. The queue lives in memory (so
 * the composer's enqueue answers at once) and is written to disk off the main thread after every change; it
 * survives a relaunch and is never evicted by the offline copy's budget. A message keeps its id on every try,
 * so a send that arrived but was never acknowledged is admitted once by the runtime.
 */
class OutboxStore(
    private val files: OfflineFiles,
    private val io: CoroutineDispatcher,
    private val scope: CoroutineScope,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private val lock = Any()
    private val _queue = MutableStateFlow(OutboxQueue())
    private val _refusals = MutableStateFlow<Map<String, Refusal>>(emptyMap())
    private val writing = Mutex()
    private val loaded = CompletableDeferred<Unit>()
    private val flushing = HashMap<String, Mutex>()
    private var goneChats: Set<String> = emptySet()
    private var listedChats: Set<String> = emptySet()

    /** Chats that exist and cannot run now: their messages wait, as they do for a computer out of reach. */
    private val unavailableChats = MutableStateFlow<Set<String>>(emptySet())

    val queue: StateFlow<OutboxQueue> = _queue.asStateFlow()

    /** Refusals by item id; a row shows its reason until it is edited or withdrawn. */
    val refusals: StateFlow<Map<String, Refusal>> = _refusals.asStateFlow()

    /** The waiting messages of one chat, oldest first. */
    fun itemsOf(sessionId: String): Flow<List<OutboxItem>> =
        _queue.map { queue -> queue.inSession(sessionId).filterNot { it.chatGone } }.distinctUntilChanged()

    /** The messages of every chat that no longer exists: no chat is left to show them in. */
    val stranded: Flow<List<OutboxItem>> = _queue.map { it.stranded() }.distinctUntilChanged()

    /**
     * What the computer's list says. The messages of the chats [gone] from it stay and are not sent; those of a
     * chat a new answer has [listed] are shown in it again, held until [retry]. The same answer told twice takes
     * nothing back: a send may have found since that a listed chat no longer exists. The messages of the chats
     * [unavailable] wait until a later answer no longer names them.
     */
    fun chatsGone(gone: Set<String>, listed: Set<String> = emptySet(), unavailable: Set<String> = emptySet()) {
        unavailableChats.value = unavailable
        val marked = synchronized(lock) {
            val news = listed != listedChats
            goneChats = gone
            listedChats = listed
            val restored = news && changeLocked(_queue.value.unstrand(listed))
            strandLocked(gone) || restored
        }
        if (marked) persist()
    }

    private fun strandLocked(sessionIds: Set<String>): Boolean = changeLocked(_queue.value.strand(sessionIds))

    private fun changeLocked(next: OutboxQueue): Boolean {
        if (next == _queue.value) return false
        _refusals.value -= next.items.filter { it.chatGone }.map { it.id }.toSet()
        _queue.value = next
        return true
    }

    /** Reads the file written before (call it once, at start); a damaged one reads as empty. Waiting messages typed meanwhile stay. */
    suspend fun load() {
        val kept = withContext(io) {
            val bytes = files.read(OfflinePaths.OUTBOX) ?: return@withContext OutboxQueue()
            runCatching { Wire.json.decodeFromString(OutboxQueue.serializer(), bytes.decodeToString()) }.getOrNull()
                ?: OutboxQueue().also { files.remove(OfflinePaths.OUTBOX) }
        }
        val changed = synchronized(lock) {
            val typed = _queue.value.items
            _queue.value = typed.fold(kept) { queue, item -> queue.enqueue(item).first }
            // The list may have answered before the file was read.
            val restored = changeLocked(_queue.value.unstrand(listedChats))
            val marked = strandLocked(goneChats)
            typed.isNotEmpty() || restored || marked
        }
        loaded.complete(Unit)
        if (changed) persist()
    }

    /** Keeps [text] for [sessionId] under [id]. Only on the main thread's say-so: no disk work happens here. */
    fun enqueue(text: String, sessionId: String, surface: String, id: String): Enqueued {
        val outcome = synchronized(lock) {
            val (next, result) = _queue.value.enqueue(OutboxItem(id, sessionId, surface, text, clock()))
            _queue.value = next
            strandLocked(goneChats)
            result
        }
        if (outcome == Enqueued.Added) persist()
        return outcome
    }

    /** Takes a message back (edited into the composer, or given up). */
    fun withdraw(id: String) {
        synchronized(lock) { _queue.value = _queue.value.withdraw(id) }
        _refusals.value -= id
        persist()
    }

    /** Sends a held message now; without an answer it waits like any other. */
    fun retry(id: String, sender: OutboxSender) {
        val surface = synchronized(lock) {
            _queue.value = _queue.value.release(id)
            _queue.value.items.firstOrNull { it.id == id }?.surface
        } ?: return
        persist()
        scope.launch { flush(surface, sender) }
    }

    /** Changes the text in place; the id stays. */
    fun edit(id: String, text: String) {
        synchronized(lock) { _queue.value = _queue.value.edit(id, text) }
        _refusals.value -= id
        persist()
    }

    /** The composer's seam for one runtime surface ([OutboxQueue.CHAT], or a code project's id). */
    internal fun composerFor(surface: String): ComposerOutbox = ComposerOutbox { text, sessionId, id ->
        // A store whose session ended writes nothing any more: the composer has to keep the text.
        if (!scope.isActive) return@ComposerOutbox false
        when (enqueue(text, sessionId, surface, id)) {
            Enqueued.Added, Enqueued.AlreadyWaiting -> true
            Enqueued.Full, Enqueued.Blank -> false
        }
    }

    /**
     * Sends [surface]'s waiting messages, each chat's in order. One the computer refuses is set aside: it stays
     * with its reason, its chat's later messages wait behind it, and the other chats go on. One that gets no
     * answer ends the pass, since no other would get through either. Two triggers at once (the socket up, the
     * app in front) never send twice. A chat the computer no longer has strands its messages. Returns how many went.
     */
    suspend fun flush(surface: String, sender: OutboxSender): Int {
        val mutex = synchronized(lock) { flushing.getOrPut(surface) { Mutex() } }
        if (!mutex.tryLock()) return 0
        try {
            var sent = 0
            val held = HashSet<String>()
            while (true) {
                val next = _queue.value.pending(surface)
                    .firstOrNull { it.sessionId !in held && it.sessionId !in unavailableChats.value } ?: return sent
                when (val result = sender.send(next)) {
                    SendResult.Sent -> {
                        withdraw(next.id)
                        sent++
                    }
                    is SendResult.Rejected -> {
                        if (!result.isRefusal()) return sent
                        if (result.code == SendResult.CHAT_GONE_CODE) {
                            if (synchronized(lock) { strandLocked(setOf(next.sessionId)) }) persist()
                        } else {
                            _refusals.value += next.id to Refusal(result.reason, result.code)
                            held += next.sessionId
                        }
                    }
                }
            }
        } finally {
            mutex.unlock()
        }
    }

    /**
     * Flushes [surface] again, after a growing pause, for as long as [connected] holds and a message could go:
     * a send that got no answer over a standing connection has no reconnect coming to take it along.
     */
    suspend fun sendWhileConnected(
        surface: String,
        connected: Flow<Boolean>,
        sender: OutboxSender,
        firstPauseMs: Long = FIRST_RETRY_MS,
        lastPauseMs: Long = LAST_RETRY_MS,
    ) {
        combine(connected, _queue, _refusals, unavailableChats) { up, queue, refused, away ->
            up && queue.pending(surface).filter { it.sessionId !in away }.couldGo(refused)
        }
            .distinctUntilChanged()
            .collectLatest { waiting ->
                var pause = firstPauseMs
                while (waiting) {
                    delay(pause)
                    flush(surface, sender)
                    pause = minOf(pause * 2, lastPauseMs)
                }
            }
    }

    /** A chat whose oldest message was refused sends nothing until that one is edited or withdrawn. */
    private fun List<OutboxItem>.couldGo(refused: Map<String, Refusal>): Boolean = distinctBy { it.sessionId }.any { it.id !in refused }

    /** Waits until every change so far is on disk. */
    suspend fun settle() {
        withContext(io) { }
        writing.withLock { }
    }

    /** Nothing is written before [load] has read the file, or a message typed first would replace the ones kept. */
    private fun persist() {
        scope.launch(io) {
            loaded.await()
            writing.withLock {
                val text = Wire.json.encodeToString(OutboxQueue.serializer(), _queue.value)
                files.write(OfflinePaths.OUTBOX, text.toByteArray())
            }
        }
    }

    internal companion object {
        /** A computer that was busy for a moment has mostly caught up by then. @provenance design */
        const val FIRST_RETRY_MS = 5_000L

        /** A message still waiting is tried about once a minute. @provenance design */
        const val LAST_RETRY_MS = 60_000L
    }

    /** The computer said no, rather than not answering; an unreadable or pin-refused answer may still be a send that arrived. */
    private fun SendResult.Rejected.isRefusal(): Boolean =
        reason != null || code !in setOf(SendResult.UNREACHABLE_CODE, SendResult.UNREADABLE_CODE, SendResult.PIN_CODE)
}
