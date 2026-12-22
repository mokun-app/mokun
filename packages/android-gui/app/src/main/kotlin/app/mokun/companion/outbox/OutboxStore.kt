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
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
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

    val queue: StateFlow<OutboxQueue> = _queue.asStateFlow()

    /** Refusals by item id; a row shows its reason until it is edited or withdrawn. */
    val refusals: StateFlow<Map<String, Refusal>> = _refusals.asStateFlow()

    /** The waiting messages of one chat, oldest first. */
    fun itemsOf(sessionId: String): Flow<List<OutboxItem>> = _queue.map { it.inSession(sessionId) }.distinctUntilChanged()

    /** Reads the file written before (call it once, at start); a damaged one reads as empty. Waiting messages typed meanwhile stay. */
    suspend fun load() {
        val kept = withContext(io) {
            val bytes = files.read(OfflinePaths.OUTBOX) ?: return@withContext OutboxQueue()
            runCatching { Wire.json.decodeFromString(OutboxQueue.serializer(), bytes.decodeToString()) }.getOrNull()
                ?: OutboxQueue().also { files.remove(OfflinePaths.OUTBOX) }
        }
        val typedFirst = synchronized(lock) {
            val typed = _queue.value.items
            _queue.value = typed.fold(kept) { queue, item -> queue.enqueue(item).first }
            typed.isNotEmpty()
        }
        loaded.complete(Unit)
        if (typedFirst) persist()
    }

    /** Keeps [text] for [sessionId] under [id]. Only on the main thread's say-so: no disk work happens here. */
    fun enqueue(text: String, sessionId: String, surface: String, id: String): Enqueued {
        val outcome = synchronized(lock) {
            val (next, result) = _queue.value.enqueue(OutboxItem(id, sessionId, surface, text, clock()))
            _queue.value = next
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

    /** Changes the text in place; the id stays. */
    fun edit(id: String, text: String) {
        synchronized(lock) { _queue.value = _queue.value.edit(id, text) }
        _refusals.value -= id
        persist()
    }

    /** The composer's seam for one runtime surface ([OutboxQueue.CHAT], or a code project's id). */
    internal fun composerFor(surface: String): ComposerOutbox = ComposerOutbox { text, sessionId, id ->
        when (enqueue(text, sessionId, surface, id)) {
            Enqueued.Added, Enqueued.AlreadyWaiting -> true
            Enqueued.Full, Enqueued.Blank -> false
        }
    }

    /**
     * Sends [surface]'s waiting messages in order. It stops at the first one the computer cannot take
     * (unreachable: it stays; refused: it stays with its reason), so the order is never broken. Two triggers
     * at once (the socket up, the app in front) never send twice. Returns how many went.
     */
    suspend fun flush(surface: String, sender: OutboxSender): Int {
        val mutex = synchronized(lock) { flushing.getOrPut(surface) { Mutex() } }
        if (!mutex.tryLock()) return 0
        try {
            var sent = 0
            while (true) {
                val next = _queue.value.pending(surface).firstOrNull() ?: return sent
                when (val result = sender.send(next)) {
                    SendResult.Sent -> {
                        withdraw(next.id)
                        sent++
                    }
                    is SendResult.Rejected -> {
                        if (result.isRefusal()) _refusals.value += next.id to Refusal(result.reason, result.code)
                        return sent
                    }
                }
            }
        } finally {
            mutex.unlock()
        }
    }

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

    /** The computer said no, rather than not answering; an unreadable or pin-refused answer may still be a send that arrived. */
    private fun SendResult.Rejected.isRefusal(): Boolean =
        reason != null || code !in setOf(SendResult.UNREACHABLE_CODE, SendResult.UNREADABLE_CODE, SendResult.PIN_CODE)
}
