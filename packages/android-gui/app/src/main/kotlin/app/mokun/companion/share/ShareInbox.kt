package app.mokun.companion.share

import app.mokun.client.wire.Wire
import app.mokun.kit.share.ShareFileRecord
import app.mokun.kit.share.ShareIntake
import app.mokun.kit.share.ShareManifest
import java.io.File
import java.io.InputStream
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.withContext

/** One item of a share as the sending app offers it; [open] reads it once, off the main thread. */
class ShareSource(val name: String?, val mimeType: String?, val declaredBytes: Long?, val open: () -> InputStream?)

/** A share waiting for the person to choose what to do with it. */
data class PendingShare(val id: String, val manifest: ShareManifest)

/**
 * What other apps share into Mokun. The contents are copied here at once, since the sending app's grant ends
 * with its screen; the draft opens from these copies, and what nobody opened is deleted after a day (SHR-1).
 * All of it is blocking disk work, so [io] is not the main thread.
 */
class ShareInbox(root: File, private val io: CoroutineDispatcher, private val clock: () -> Long = System::currentTimeMillis) {
    private val root: File = root.also { it.mkdirs() }.canonicalFile
    private val _pending = MutableStateFlow<PendingShare?>(null)

    /** The newest share not yet taken into a draft. */
    val pending: StateFlow<PendingShare?> = _pending.asStateFlow()

    /** Copies [sources] and [text] into a new batch; null when nothing could be kept. Files beyond the limits are left out and counted. */
    suspend fun store(subject: String?, text: String?, sources: List<ShareSource>): PendingShare? = withContext(io) {
        val id = UUID.randomUUID().toString()
        val batch = File(root, id).also { it.mkdirs() }
        val taken = HashSet<String>()
        val records = ArrayList<ShareFileRecord>()
        var skipped = 0
        for ((position, source) in sources.withIndex()) {
            if (records.size >= ShareIntake.MAX_FILES) {
                skipped++
                continue
            }
            val record = copyOne(batch, source, position, taken)
            if (record == null) skipped++ else records += record
        }
        val manifest = ShareManifest(clock(), ShareIntake.messageText(subject, text), records, skipped)
        if (manifest.isEmpty) {
            batch.deleteRecursively()
            return@withContext null
        }
        writeManifest(batch, manifest)
        PendingShare(id, manifest).also { _pending.value = it }
    }

    /** Reads the batches left on disk (after the process died), drops the old ones, and publishes the newest. */
    suspend fun load() {
        withContext(io) {
            sweep()
            val newest = batches().mapNotNull { dir -> manifestOf(dir)?.let { PendingShare(dir.name, it) } }.maxByOrNull { it.manifest.createdAt }
            if (_pending.value == null) _pending.value = newest
        }
    }

    /** The file of [name] in batch [id], for the composer to read; null when it is gone. */
    fun file(id: String, name: String): File? {
        if (!ShareIntake.isBatchId(id) || name != File(name).name) return null
        return File(File(root, id), "files/$name").takeIf { it.isFile }
    }

    /** The share was taken into a draft or dismissed: its copies are deleted. */
    suspend fun release(id: String) {
        withContext(io) {
            if (ShareIntake.isBatchId(id)) File(root, id).deleteRecursively()
        }
        if (_pending.value?.id == id) _pending.value = null
    }

    /** Deletes every batch older than the retention, finished or not. */
    suspend fun sweepNow() {
        withContext(io) { sweep() }
        if (_pending.value?.let { File(root, it.id).exists() } == false) _pending.value = null
    }

    private fun sweep() {
        val now = clock()
        for (dir in batches()) {
            val born = manifestOf(dir)?.createdAt ?: dir.lastModified()
            if (ShareIntake.expired(born, now)) dir.deleteRecursively()
        }
        root.listFiles()?.filter { it.isFile }?.forEach { it.delete() }
    }

    private fun batches(): List<File> = root.listFiles()?.filter { it.isDirectory && ShareIntake.isBatchId(it.name) }.orEmpty()

    private fun copyOne(batch: File, source: ShareSource, position: Int, taken: MutableSet<String>): ShareFileRecord? {
        if ((source.declaredBytes ?: 0L) > ShareIntake.MAX_FILE_BYTES) return null
        val folder = File(batch, "files").also { it.mkdirs() }
        val name = ShareIntake.uniqueName(ShareIntake.fileName(source.name, source.mimeType, position), taken)
        val target = File(folder, name)
        val written = runCatching {
            source.open()?.use { input -> copyBounded(input, target) }
        }.getOrNull()
        if (written == null) {
            target.delete()
            return null
        }
        taken += name
        return ShareFileRecord(name, source.mimeType, written)
    }

    /** Copies at most the file limit; a larger stream is dropped whole, however big the sender said it was. */
    private fun copyBounded(input: InputStream, target: File): Long? {
        var total = 0L
        target.outputStream().use { out ->
            val buffer = ByteArray(BUFFER)
            while (true) {
                val n = input.read(buffer)
                if (n < 0) break
                total += n
                if (total > ShareIntake.MAX_FILE_BYTES) return null
                out.write(buffer, 0, n)
            }
        }
        return total
    }

    private fun writeManifest(batch: File, manifest: ShareManifest) {
        val temp = File(batch, "manifest.tmp")
        temp.writeBytes(Wire.json.encodeToString(ShareManifest.serializer(), manifest).toByteArray())
        Files.move(temp.toPath(), File(batch, MANIFEST).toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
    }

    private fun manifestOf(dir: File): ShareManifest? = runCatching {
        Wire.json.decodeFromString(ShareManifest.serializer(), File(dir, MANIFEST).readText())
    }.getOrNull()

    private companion object {
        const val MANIFEST = "manifest.json"
        const val BUFFER = 64 * 1024
    }
}
