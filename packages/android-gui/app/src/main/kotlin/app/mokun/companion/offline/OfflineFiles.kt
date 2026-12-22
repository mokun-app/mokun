package app.mokun.companion.offline

import app.mokun.companion.files.readStart
import app.mokun.kit.offline.OfflineBudget
import java.io.File
import java.io.IOException
import java.nio.file.AtomicMoveNotSupportedException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.util.UUID

/**
 * The files of one computer's offline copy under [root]: atomic writes, reads that count as use, and a byte
 * budget that drops the least recently used file first. Blocking, so callers keep it off the main thread
 * ([HostCopy] does). A path that would leave [root] is refused; a file that cannot be read reads as absent.
 */
class OfflineFiles(val root: File, private val budget: Long = OfflineBudget.DEFAULT_BYTES) {
    /** Creates the folder and clears what a killed write left behind. */
    fun prepare() {
        root.mkdirs()
        canonicalRoot.walkBottomUp().filter { it.isFile && it.name.startsWith(TEMP_PREFIX) }.forEach { it.delete() }
    }

    /** Writes [bytes] at [path] (relative to the root) so a reader sees the old file or the new one, never half; then trims to the budget. */
    fun write(path: String, bytes: ByteArray): Boolean {
        val target = resolve(path) ?: return false
        return try {
            target.parentFile?.mkdirs()
            val temp = File(target.parentFile, TEMP_PREFIX + UUID.randomUUID())
            try {
                java.io.FileOutputStream(temp).use { out ->
                    out.write(bytes)
                    out.fd.sync()
                }
                move(temp, target)
            } finally {
                temp.delete()
            }
            evict()
            true
        } catch (_: IOException) {
            false
        }
    }

    /** The file's bytes; reading counts as use, so a chat the person keeps opening outlives older ones. */
    fun read(path: String): ByteArray? {
        val bytes = peek(path) ?: return null
        resolve(path)?.setLastModified(System.currentTimeMillis())
        return bytes
    }

    /** The file's bytes without counting as use (a search over every chat must not make them all recent). */
    fun peek(path: String): ByteArray? {
        val file = resolve(path)?.takeIf { it.isFile } ?: return null
        return try {
            file.readBytes()
        } catch (_: IOException) {
            null
        }
    }

    /** The first [count] bytes, without counting as use. */
    fun head(path: String, count: Int): ByteArray? {
        val file = resolve(path)?.takeIf { it.isFile } ?: return null
        return try {
            file.readStart(count)
        } catch (_: IOException) {
            null
        }
    }

    /** When the file was last written or read, in milliseconds; null when it is absent. */
    fun touchedAt(path: String): Long? = resolve(path)?.takeIf { it.isFile }?.lastModified()

    fun remove(path: String) {
        resolve(path)?.delete()
    }

    fun exists(path: String): Boolean = resolve(path)?.isFile == true

    /** Every file of the copy, relative to the root. */
    fun paths(prefix: String = ""): List<String> {
        val base = resolve(prefix.ifEmpty { "." }) ?: return emptyList()
        if (!base.exists()) return emptyList()
        return base.walkTopDown().filter { it.isFile && !it.name.startsWith(TEMP_PREFIX) }.map { it.relativeTo(canonicalRoot).path }.toList()
    }

    fun totalBytes(): Long = entries().sumOf { it.bytes }

    /** Forgets everything of this computer. */
    fun purge() {
        root.deleteRecursively()
    }

    fun entries(): List<OfflineBudget.Entry> =
        if (!root.exists()) emptyList()
        else canonicalRoot.walkTopDown().filter { it.isFile && !it.name.startsWith(TEMP_PREFIX) }
            .map { OfflineBudget.Entry(it.relativeTo(canonicalRoot).path, it.length(), it.lastModified()) }.toList()

    private fun evict() {
        for (path in OfflineBudget.victims(entries(), budget)) remove(path)
    }

    /** The root with symbolic links resolved: paths are compared and made relative against this one. */
    private val canonicalRoot: File get() = root.canonicalFile

    private fun resolve(path: String): File? {
        val base = canonicalRoot
        val file = File(base, path).canonicalFile
        return file.takeIf { it == base || it.path.startsWith(base.path + File.separator) }
    }

    private fun move(from: File, to: File) {
        try {
            Files.move(from.toPath(), to.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
        } catch (_: AtomicMoveNotSupportedException) {
            Files.move(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING)
        }
    }

    private companion object {
        const val TEMP_PREFIX = ".tmp-"
    }
}
