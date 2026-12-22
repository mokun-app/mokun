package app.mokun.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechModelInstaller
import app.mokun.kit.speech.SpeechModelPlan
import app.mokun.kit.speech.SpeechModelTransport
import java.io.File
import java.util.concurrent.CancellationException
import java.util.concurrent.atomic.AtomicLong
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.job
import kotlinx.coroutines.withContext

/** The person turned the download down. */
public class SpeechModelDeclined : Exception("download declined")

/**
 * The speech models on this phone: which engines are installed, what a download costs, the download with its
 * progress, and removal. The files come once from the paired computer; synthesis then runs from the folder.
 * [root] is app-private storage, which the app's backup rules leave out: the computer holds the originals.
 */
public class SpeechModelStore(
    root: File,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default),
) {
    /** A download in progress. */
    public data class Activity(val engine: SpeechEngine, val receivedBytes: Long, val totalBytes: Long) {
        /** The computer's file list is being read, no bytes move yet. */
        val isChecking: Boolean get() = totalBytes == 0L
        val fraction: Float get() = if (totalBytes > 0) minOf(1f, receivedBytes.toFloat() / totalBytes) else 0f
    }

    private class Flight(val job: Deferred<File>) {
        var waiters = 0
    }

    private val installer = SpeechModelInstaller(root)
    private val lock = Any()
    private val running = mutableMapOf<SpeechEngine, Flight>()

    /** Engines whose file list was compared with the computer's since this store started. */
    private val checked = mutableSetOf<SpeechEngine>()
    private val _activity = MutableStateFlow<Activity?>(null)
    private val _diskBytes = MutableStateFlow(0L)
    private val _installed = MutableStateFlow<Set<SpeechEngine>>(emptySet())

    /** The download in progress; null while nothing downloads. */
    public val activity: StateFlow<Activity?> = _activity

    /** Bytes the store holds on disk, staging included. */
    public val diskBytes: StateFlow<Long> = _diskBytes
    public val installed: StateFlow<Set<SpeechEngine>> = _installed

    /** The engine's folder when a complete install is on disk. Reads files: not for the main thread. */
    public fun folder(engine: SpeechEngine): File? = installer.folder(engine).takeIf { installer.installed(engine) != null }

    public suspend fun refresh(): Unit = withContext(Dispatchers.IO) {
        _installed.value = SpeechEngine.entries.filter { installer.installed(it) != null }.toSet()
        _diskBytes.value = installer.diskBytes()
    }

    /** What reaching [engine] would download now; reads the computer's file list. Throws [app.mokun.kit.speech.SpeechPlanFailure] or the transport's error. */
    public suspend fun plan(engine: SpeechEngine, transport: SpeechModelTransport): SpeechModelPlan = withContext(Dispatchers.IO) {
        SpeechModelPlan.make(engine, transport.manifest(), installer.installed(engine))
    }

    /**
     * The folder of [engine], installed or brought up to date first. One flight per engine, shared by every
     * caller and cancelled when the last one leaves. An installed engine keeps working when the computer cannot
     * be asked. [confirm] is asked before a download of [CONFIRM_ABOVE_BYTES] or more; a "no" throws [SpeechModelDeclined].
     */
    public suspend fun ensureReady(
        engine: SpeechEngine,
        transport: SpeechModelTransport,
        confirm: suspend (SpeechEngine, Long) -> Boolean,
    ): File {
        val flight = synchronized(lock) {
            running.getOrPut(engine) {
                Flight(scope.async { prepare(engine, transport, confirm) }).also { created ->
                    created.job.invokeOnCompletion { synchronized(lock) { if (running[engine] === created) running.remove(engine) } }
                }
            }.also { it.waiters++ }
        }
        try {
            return flight.job.await()
        } finally {
            synchronized(lock) {
                flight.waiters--
                if (flight.waiters == 0) flight.job.cancel()
            }
        }
    }

    private suspend fun prepare(engine: SpeechEngine, transport: SpeechModelTransport, confirm: suspend (SpeechEngine, Long) -> Boolean): File {
        try {
            val local = withContext(Dispatchers.IO) { folder(engine) }
            if (local != null && synchronized(lock) { engine in checked }) return local
            _activity.value = Activity(engine, 0, 0)
            val plan = try {
                plan(engine, transport)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (local != null) return local
                throw e
            }
            synchronized(lock) { checked += engine }
            if (plan.isUpToDate && local != null) return local
            if (plan.downloadBytes >= CONFIRM_ABOVE_BYTES) {
                _activity.value = null
                if (!confirm(engine, plan.downloadBytes)) throw SpeechModelDeclined()
            }
            download(plan, transport)
            return installer.folder(engine)
        } finally {
            _activity.value = null
            withContext(NonCancellable) { refresh() }
        }
    }

    private suspend fun download(plan: SpeechModelPlan, transport: SpeechModelTransport) {
        val total = maxOf(plan.downloadBytes, 1L)
        _activity.value = Activity(plan.engine, 0, total)
        val last = AtomicLong(-1)
        withContext(Dispatchers.IO) {
            val job = coroutineContext.job
            installer.install(plan, transport, isCancelled = { !job.isActive }) { received ->
                val step = received shr PROGRESS_STEP_SHIFT
                if (last.getAndSet(step) != step) _activity.value = Activity(plan.engine, received, total)
            }
        }
    }

    /** Deletes every downloaded voice. */
    public suspend fun removeAll() {
        val flights = synchronized(lock) { running.values.toList().also { checked.clear() } }
        flights.forEach { it.job.cancel() }
        withContext(Dispatchers.IO) { installer.removeAll() }
        refresh()
    }

    public companion object {
        /**
         * Downloads of this size or more ask first: a voice is 100 MB and more.
         * @provenance design
         */
        public const val CONFIRM_ABOVE_BYTES: Long = 20L * 1_048_576

        /**
         * Progress reaches the screen once per 256 KiB.
         * @provenance design
         */
        private const val PROGRESS_STEP_SHIFT = 18
    }
}
