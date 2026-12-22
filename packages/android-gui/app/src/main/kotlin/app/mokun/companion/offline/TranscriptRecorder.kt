package app.mokun.companion.offline

import app.mokun.kit.offline.OfflineWrites
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull

/**
 * Keeps the chat the stream carries on the phone, shortly after it settles. A chat that is running or
 * incognito is never written; a chat left before its
 * write came is written at once. Runs on the scope given, which must be single-threaded (the app's main scope).
 */
class TranscriptRecorder(
    private val copy: HostCopy,
    private val scope: CoroutineScope,
    private val debounceMillis: Long = DEBOUNCE_MS,
) {
    private var staged: KeptTranscript? = null
    private var written: KeptTranscript? = null
    private var timer: Job? = null

    /** Starts watching [states], the held state of one connection. */
    fun watch(states: Flow<JsonObject>): Job = scope.launch {
        states.collect { observe(it) }
    }

    private suspend fun observe(state: JsonObject) {
        val id = (state["sessionId"] as? JsonPrimitive)?.contentOrNull
        val generating = (state["generating"] as? JsonPrimitive)?.booleanOrNull == true
        val incognito = (state["incognito"] as? JsonPrimitive)?.booleanOrNull == true
        if (staged != null && id != staged?.sessionId) flush()
        if (incognito && !id.isNullOrEmpty()) {
            if (staged?.sessionId == id) cancelStaged()
            return
        }
        if (generating) return
        val next = KeptTranscript.of(state)
        if (!OfflineWrites.mayKeepTranscript(id, incognito, generating, next != null) || next == null) return
        if (sameAs(written, next) || sameAs(staged, next)) return
        staged = next
        timer?.cancel()
        timer = scope.launch {
            delay(debounceMillis)
            writeStaged()
        }
    }

    /** Writes what is waiting now; the app calls it when it leaves the screen. */
    suspend fun flush() {
        timer?.cancel()
        writeStaged()
    }

    private suspend fun writeStaged() {
        val waiting = staged ?: return
        staged = null
        copy.saveTranscript(waiting)
        written = waiting
    }

    private fun cancelStaged() {
        timer?.cancel()
        staged = null
    }

    private fun sameAs(old: KeptTranscript?, next: KeptTranscript): Boolean =
        old != null && old.sessionId == next.sessionId &&
            (old.messages === next.messages || old.messages == next.messages) &&
            (old.todos === next.todos || old.todos == next.todos)

    companion object {
        /** Quiet time after the last change before the file is written. */
        const val DEBOUNCE_MS: Long = 1_000
    }
}
