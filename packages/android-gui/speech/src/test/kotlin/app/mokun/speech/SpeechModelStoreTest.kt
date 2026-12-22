package app.mokun.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechEngineFiles
import app.mokun.kit.speech.SpeechModelEngineEntry
import app.mokun.kit.speech.SpeechModelFile
import app.mokun.kit.speech.SpeechModelManifest
import app.mokun.kit.speech.SpeechModelTransport
import java.io.File
import java.io.IOException
import java.nio.file.Path
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicInteger
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.io.TempDir

/** A computer that serves one engine; big files make the download ask first. */
private class Served(val fileBytes: Int) : SpeechModelTransport {
    val bodies = SpeechEngineFiles.required(SpeechEngine.Supertonic).associateWith { ByteArray(fileBytes) { (it % 200).toByte() } }
    val manifests = AtomicInteger()
    val downloads = AtomicInteger()
    var offline = false

    override fun manifest(): SpeechModelManifest {
        manifests.incrementAndGet()
        if (offline) throw IOException("offline")
        val files = bodies.map { (name, bytes) -> SpeechModelFile(name, bytes.size.toLong(), MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }) }
        return SpeechModelManifest(listOf(SpeechModelEngineEntry("supertonic", "1", files)))
    }

    override fun download(file: SpeechModelFile, engine: SpeechEngine, destination: File, resumeAt: Long, isCancelled: () -> Boolean, progress: (Long) -> Unit) {
        downloads.incrementAndGet()
        destination.parentFile?.mkdirs()
        destination.writeBytes(bodies.getValue(file.name))
        progress(file.size)
    }
}

class SpeechModelStoreTest {
    @TempDir
    lateinit var dir: Path

    private val store by lazy { SpeechModelStore(File(dir.toFile(), "models")) }

    @Test
    fun smallDownloadsRunWithoutAskingAndLeaveTheEngineInstalled() = runBlocking {
        val computer = Served(100)
        val folder = store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> error("asked") }
        assertTrue(File(folder, "voice.bin").isFile)
        assertEquals(setOf(SpeechEngine.Supertonic), store.installed.value)
        assertTrue(store.diskBytes.value > 0)
        assertNull(store.activity.value)
    }

    @Test
    fun aBigDownloadAsksWithItsSizeAndNoMeansNothingIsFetched() = runBlocking {
        val computer = Served(SpeechModelStore.CONFIRM_ABOVE_BYTES.toInt() / 7 + 1)
        var asked = 0L
        assertFailsWith<SpeechModelDeclined> { store.ensureReady(SpeechEngine.Supertonic, computer) { _, bytes -> asked = bytes; false } }
        assertEquals(computer.bodies.values.sumOf { it.size.toLong() }, asked)
        assertEquals(0, computer.downloads.get())
        assertNull(store.folder(SpeechEngine.Supertonic))
        val folder = store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true }
        assertNotNull(folder)
        assertEquals(7, computer.downloads.get())
    }

    @Test
    fun anInstalledEngineIsOnlyComparedOncePerRunAndSurvivesAnOfflineComputer() = runBlocking {
        val computer = Served(100)
        store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true }
        store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true }
        assertEquals(1, computer.manifests.get())
        val fresh = SpeechModelStore(File(dir.toFile(), "models"))
        computer.offline = true
        assertNotNull(fresh.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true })
    }

    @Test
    fun anEngineNotInstalledNeedsTheComputer() = runBlocking {
        val computer = Served(100).also { it.offline = true }
        assertFailsWith<IOException> { store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true } }
        assertNull(store.activity.value)
    }

    @Test
    fun callersAtTheSameTimeShareOneDownload() = runBlocking {
        val computer = Served(100)
        val folders = (1..4).map { async { store.ensureReady(SpeechEngine.Supertonic, computer) { _, _ -> true } } }.awaitAll()
        assertEquals(1, folders.toSet().size)
        assertEquals(7, computer.downloads.get())
    }

    @Test
    fun removeAllDeletesTheVoices() = runBlocking {
        store.ensureReady(SpeechEngine.Supertonic, Served(100)) { _, _ -> true }
        store.removeAll()
        assertEquals(emptySet(), store.installed.value)
        assertEquals(0L, store.diskBytes.value)
    }
}
