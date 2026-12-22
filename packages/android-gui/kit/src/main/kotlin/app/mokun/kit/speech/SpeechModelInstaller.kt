package app.mokun.kit.speech

import java.io.File
import java.io.IOException
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CancellationException
import kotlinx.serialization.json.Json

/**
 * How the phone gets the speech model files from its computer. Blocking calls: the installer runs on a
 * worker thread, and [isCancelled] is polled while bytes arrive.
 */
public interface SpeechModelTransport {
    public fun manifest(): SpeechModelManifest

    /**
     * Writes the bytes of [file] from byte [resumeAt] on into [destination] (appending when [resumeAt] is above
     * zero), reporting the bytes the file has on disk. A server that ignores the range restarts the file; the
     * file is complete when this returns.
     */
    public fun download(
        file: SpeechModelFile,
        engine: SpeechEngine,
        destination: File,
        resumeAt: Long,
        isCancelled: () -> Boolean,
        progress: (Long) -> Unit,
    )
}

public sealed class SpeechInstallFailure(message: String) : IOException(message) {
    public class DigestMismatch(public val name: String) : SpeechInstallFailure("digest mismatch")

    public class NotEnoughSpace(public val neededBytes: Long) : SpeechInstallFailure("not enough space")
}

/**
 * The files of the speech model store: installs one engine atomically (download into a staging folder,
 * verify, then swap folders), reads what is installed and removes it. No state of its own.
 */
public class SpeechModelInstaller(private val root: File) {
    public fun folder(engine: SpeechEngine): File = File(root, engine.id)

    private fun staging(engine: SpeechEngine): File = File(File(root, STAGING), engine.id)

    /** What the engine folder claims to hold, when every file is there at its size; null otherwise. */
    public fun installed(engine: SpeechEngine): SpeechInstalledRecord? {
        val folder = folder(engine)
        val record = runCatching { json.decodeFromString(SpeechInstalledRecord.serializer(), File(folder, RECORD).readText()) }.getOrNull()
            ?: return null
        if (!SpeechEngineFiles.isComplete(engine, record.files.map { it.name }.toSet())) return null
        val intact = record.files.all { file -> SpeechModelPath.resolve(file.name, folder)?.let { it.isFile && it.length() == file.size } == true }
        return record.takeIf { intact }
    }

    /** Bytes the store holds on disk (every engine, staging included). */
    public fun diskBytes(): Long = root.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    /**
     * Brings the engine folder to [plan]: reuses unchanged files, downloads the rest, verifies every download
     * against its digest and swaps the finished folder in. [progress] gets the bytes of `plan.toDownload` done
     * so far. Throws [CancellationException] when [isCancelled] turns true.
     */
    public fun install(plan: SpeechModelPlan, transport: SpeechModelTransport, isCancelled: () -> Boolean, progress: (Long) -> Unit) {
        requireSpace(plan.downloadBytes)
        val staging = staging(plan.engine)
        prepareStaging(staging, plan.version)
        val live = folder(plan.engine)
        var done = 0L
        for (file in plan.files) {
            if (isCancelled()) throw CancellationException()
            val target = SpeechModelPath.resolve(file.name, staging) ?: throw SpeechPlanFailure.UnsafeFileName(file.name)
            target.parentFile?.mkdirs()
            if (hasSize(target, file.size)) {
                if (file in plan.toDownload) {
                    done += file.size
                    progress(done)
                }
                continue
            }
            val source = SpeechModelPath.resolve(file.name, live)
            if (file in plan.reusable && source != null && hasSize(source, file.size)) {
                Files.copy(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
                continue
            }
            val base = done
            fetch(file, plan.engine, target, transport, isCancelled) { progress(base + it) }
            done += file.size
            progress(done)
        }
        File(staging, RECORD).writeText(json.encodeToString(SpeechInstalledRecord.serializer(), SpeechInstalledRecord(plan.version, plan.files)))
        swapIn(plan.engine)
    }

    /**
     * One file: resume a `.part`, verify, and only then give it its name. A digest mismatch of a resumed file
     * restarts it from zero once (the partial may be corrupt); a mismatch of a fresh download is the computer's file.
     */
    private fun fetch(
        file: SpeechModelFile,
        engine: SpeechEngine,
        target: File,
        transport: SpeechModelTransport,
        isCancelled: () -> Boolean,
        progress: (Long) -> Unit,
    ) {
        val part = File(target.path + PART)
        var restarted = false
        while (true) {
            val have = if (part.isFile) part.length() else null
            val offset = have?.takeIf { it <= file.size } ?: 0L
            if (have != null && offset == 0L) part.delete()
            if (offset < file.size || !part.exists()) transport.download(file, engine, part, offset, isCancelled, progress)
            if (sha256(part) == file.sha256.lowercase()) {
                Files.move(part.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
                return
            }
            part.delete()
            if (restarted || offset == 0L) throw SpeechInstallFailure.DigestMismatch(file.name)
            restarted = true
        }
    }

    /** A staging folder of another version holds files of other bytes: it starts clean. */
    private fun prepareStaging(staging: File, version: String) {
        val marker = File(staging, VERSION_MARK)
        if (marker.takeIf { it.isFile }?.readText() != version) staging.deleteRecursively()
        staging.mkdirs()
        marker.writeText(version)
    }

    /** The finished staging folder replaces the live one; the old version goes through a trash folder so a failed move puts it back. */
    private fun swapIn(engine: SpeechEngine) {
        val live = folder(engine)
        val staging = staging(engine)
        val trash = File(File(root, TRASH), "${engine.id}-${UUID.randomUUID()}")
        File(staging, VERSION_MARK).delete()
        val hadLive = live.exists()
        if (hadLive) {
            trash.parentFile?.mkdirs()
            Files.move(live.toPath(), trash.toPath())
        }
        try {
            Files.move(staging.toPath(), live.toPath())
        } catch (e: IOException) {
            if (hadLive) Files.move(trash.toPath(), live.toPath())
            throw e
        }
        File(root, TRASH).deleteRecursively()
    }

    public fun remove(engine: SpeechEngine) {
        folder(engine).deleteRecursively()
        staging(engine).deleteRecursively()
    }

    public fun removeAll() {
        SpeechEngine.entries.forEach(::remove)
        File(root, STAGING).deleteRecursively()
        File(root, TRASH).deleteRecursively()
    }

    private fun requireSpace(bytes: Long) {
        root.mkdirs()
        val free = root.usableSpace
        if (free in 1 until bytes + SPACE_MARGIN) throw SpeechInstallFailure.NotEnoughSpace(bytes + SPACE_MARGIN)
    }

    private fun hasSize(file: File, size: Long): Boolean = file.isFile && file.length() == size

    public companion object {
        public const val RECORD: String = ".installed.json"
        private const val STAGING = ".staging"
        private const val TRASH = ".trash"
        private const val PART = ".part"
        private const val VERSION_MARK = ".version"

        /**
         * Free space the download needs besides its bytes, for the swap.
         * @provenance design
         */
        private const val SPACE_MARGIN: Long = 64L * 1_048_576
        private val json = Json { ignoreUnknownKeys = true }

        /** Lowercase hex SHA-256 of a file, read in 1 MiB steps. */
        public fun sha256(file: File): String {
            val digest = MessageDigest.getInstance("SHA-256")
            file.inputStream().use { input ->
                val buffer = ByteArray(1 shl 20)
                while (true) {
                    val read = input.read(buffer)
                    if (read < 0) break
                    digest.update(buffer, 0, read)
                }
            }
            return digest.digest().joinToString("") { "%02x".format(it) }
        }
    }
}
