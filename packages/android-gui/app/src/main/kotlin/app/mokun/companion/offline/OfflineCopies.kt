package app.mokun.companion.offline

import android.content.Context
import app.mokun.kit.offline.OfflineBudget
import app.mokun.kit.offline.OfflinePaths
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.withContext

/**
 * The offline copies of every paired computer, one folder each under [base] so two computers never mix and
 * removing one deletes only its own files. [base] is app-private storage that the system never backs up.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class OfflineCopies(
    private val base: File,
    /** The one thread every file of the copies is touched on. */
    val io: CoroutineDispatcher = Dispatchers.IO.limitedParallelism(1),
    private val budget: Long = OfflineBudget.DEFAULT_BYTES,
) {
    private val copies = ConcurrentHashMap<String, HostCopy>()

    /** The folder of one computer, for what is kept beside its chats (waiting messages, what was announced). */
    fun filesOf(hostId: String): OfflineFiles = OfflineFiles(File(base, OfflinePaths.safeName(hostId)), budget)

    fun forHost(hostId: String): HostCopy = copies.getOrPut(hostId) {
        HostCopy(filesOf(hostId), io)
    }

    /** Forgets everything of one computer, its waiting messages included. */
    suspend fun purge(hostId: String) {
        copies.remove(hostId)
        withContext(io) { File(base, OfflinePaths.safeName(hostId)).deleteRecursively() }
    }

    /** Clears what a killed write left behind in every folder; run once at start. */
    suspend fun sweepLeftovers() {
        withContext(io) { base.listFiles { f -> f.isDirectory }?.forEach { OfflineFiles(it, budget).prepare() } }
    }

    companion object {
        fun at(context: Context): OfflineCopies = OfflineCopies(File(context.noBackupFilesDir, "offline"))
    }
}
