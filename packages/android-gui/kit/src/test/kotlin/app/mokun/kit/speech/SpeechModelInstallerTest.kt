package app.mokun.kit.speech

import java.io.File
import java.io.RandomAccessFile
import java.nio.file.Path
import java.security.MessageDigest
import java.util.concurrent.CancellationException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import org.junit.jupiter.api.io.TempDir

private fun sha(bytes: ByteArray): String = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

private fun blob(seed: Int, size: Int): ByteArray = ByteArray(size) { ((it * 31 + seed) % 251).toByte() }

/** A computer that serves [files] by name; [downloads] lists what was asked for as (name, resumeAt). */
private class FakeTransport(val version: String, val files: Map<String, ByteArray>) : SpeechModelTransport {
    val downloads = mutableListOf<Pair<String, Long>>()
    var ignoresRange = false
    var corrupt: Set<String> = emptySet()

    fun manifest(engine: SpeechEngine = SpeechEngine.Supertonic) = SpeechModelManifest(
        listOf(SpeechModelEngineEntry(engine.id, version, files.map { (name, bytes) -> SpeechModelFile(name, bytes.size.toLong(), sha(bytes)) })),
    )

    override fun manifest(): SpeechModelManifest = manifest(SpeechEngine.Supertonic)

    override fun download(
        file: SpeechModelFile,
        engine: SpeechEngine,
        destination: File,
        resumeAt: Long,
        isCancelled: () -> Boolean,
        progress: (Long) -> Unit,
    ) {
        downloads += file.name to resumeAt
        val from = if (ignoresRange) 0L else resumeAt
        val bytes = files.getValue(file.name).copyOf().also { if (file.name in corrupt) it[it.size - 1] = (it[it.size - 1] + 1).toByte() }
        destination.parentFile?.mkdirs()
        RandomAccessFile(destination, "rw").use { out ->
            out.setLength(from)
            out.seek(from)
            out.write(bytes, from.toInt(), bytes.size - from.toInt())
        }
        progress(bytes.size.toLong())
    }
}

private val names = SpeechEngineFiles.required(SpeechEngine.Supertonic)

private fun served(version: String, seed: Int = 1, override: Map<String, ByteArray> = emptyMap()) =
    FakeTransport(version, names.associateWith { blob(seed + it.length, 400) } + override)

class SpeechModelInstallerTest {
    @TempDir
    lateinit var dir: Path

    private val root get() = File(dir.toFile(), "SpeechModels")

    private fun install(transport: FakeTransport, installer: SpeechModelInstaller, cancelled: () -> Boolean = { false }, progress: (Long) -> Unit = {}) {
        val plan = SpeechModelPlan.make(SpeechEngine.Supertonic, transport.manifest(), installer.installed(SpeechEngine.Supertonic))
        installer.install(plan, transport, cancelled, progress)
    }

    @Test
    fun installsEveryFileAndLeavesARecordOfThem() {
        val installer = SpeechModelInstaller(root)
        val transport = served("v1")
        val reported = mutableListOf<Long>()
        install(transport, installer, progress = { reported += it })
        val record = assertNotNull(installer.installed(SpeechEngine.Supertonic))
        assertEquals("v1", record.version)
        assertEquals(names.toSet(), record.files.map { it.name }.toSet())
        assertEquals(names.sumOf { 400L }, reported.last())
        assertTrue(File(installer.folder(SpeechEngine.Supertonic), "voice.bin").isFile)
        val recordBytes = File(installer.folder(SpeechEngine.Supertonic), SpeechModelInstaller.RECORD).length()
        assertEquals(names.size * 400L + recordBytes, installer.diskBytes())
    }

    @Test
    fun resumesAPartialFileFromItsLength() {
        val installer = SpeechModelInstaller(root)
        val transport = served("v1")
        val staging = File(root, ".staging/supertonic").also { it.mkdirs() }
        File(staging, ".version").writeText("v1")
        File(staging, "tts.json.part").writeBytes(transport.files.getValue("tts.json").copyOf(150))
        install(transport, installer)
        assertTrue(transport.downloads.contains("tts.json" to 150L), transport.downloads.toString())
        assertNotNull(installer.installed(SpeechEngine.Supertonic))
    }

    @Test
    fun aServerThatIgnoresTheRangeStartsTheFileOver() {
        val installer = SpeechModelInstaller(root)
        val transport = served("v1").also { it.ignoresRange = true }
        val staging = File(root, ".staging/supertonic").also { it.mkdirs() }
        File(staging, ".version").writeText("v1")
        File(staging, "tts.json.part").writeBytes(transport.files.getValue("tts.json").copyOf(150))
        install(transport, installer)
        assertEquals(transport.files.getValue("tts.json").toList(), File(installer.folder(SpeechEngine.Supertonic), "tts.json").readBytes().toList())
    }

    @Test
    fun aCorruptResumedPartialIsRestartedOnceFromZero() {
        val installer = SpeechModelInstaller(root)
        val transport = served("v1")
        val staging = File(root, ".staging/supertonic").also { it.mkdirs() }
        File(staging, ".version").writeText("v1")
        File(staging, "voice.bin.part").writeBytes(ByteArray(120) { 9 })
        install(transport, installer)
        assertEquals(listOf("voice.bin" to 120L, "voice.bin" to 0L), transport.downloads.filter { it.first == "voice.bin" })
        assertNotNull(installer.installed(SpeechEngine.Supertonic))
    }

    @Test
    fun aDigestMismatchOfAFreshDownloadFailsAndInstallsNothing() {
        val installer = SpeechModelInstaller(root)
        val transport = served("v1").also { it.corrupt = setOf("tts.json") }
        val manifest = transport.manifest()
        val plan = SpeechModelPlan.make(SpeechEngine.Supertonic, manifest, null)
        // The manifest holds the digest of the true bytes; the transport serves altered ones.
        val failure = assertFailsWith<SpeechInstallFailure.DigestMismatch> { installer.install(plan, transport, { false }) {} }
        assertEquals("tts.json", failure.name)
        assertNull(installer.installed(SpeechEngine.Supertonic))
        assertFalse(installer.folder(SpeechEngine.Supertonic).exists())
    }

    @Test
    fun unsafeNamesNeverReachDisk() {
        val bad = SpeechModelManifest(listOf(SpeechModelEngineEntry("supertonic", "v1", listOf(SpeechModelFile("../evil.bin", 1, "00")))))
        assertEquals("../evil.bin", assertFailsWith<SpeechPlanFailure.UnsafeFileName> { SpeechModelPlan.make(SpeechEngine.Supertonic, bad, null) }.name)
        for (name in listOf("/etc/x", "a/../b", "a//b", "a\\b", "", ".", "a/.", "a\u0000b")) {
            assertNull(SpeechModelPath.components(name), name)
        }
        assertNull(SpeechModelPath.resolve("..", root))
        assertEquals(File(root.toPath().toAbsolutePath().normalize().toFile(), "dict/x.bin"), SpeechModelPath.resolve("dict/x.bin", root))
        assertEquals(listOf("kokoro-zh", "dict", "x y.bin"), SpeechModelPath.routeSegments(SpeechEngine.KokoroChinese, "dict/x y.bin"))
    }

    @Test
    fun anEngineThatIsMissingOrIncompleteGivesNoPlan() {
        val manifest = served("v1").manifest()
        assertFailsWith<SpeechPlanFailure.EngineNotOnComputer> { SpeechModelPlan.make(SpeechEngine.KokoroChinese, manifest, null) }
        val partial = SpeechModelManifest(listOf(SpeechModelEngineEntry("supertonic", "v1", manifest.engines[0].files.drop(1))))
        assertFailsWith<SpeechPlanFailure.IncompleteEngine> { SpeechModelPlan.make(SpeechEngine.Supertonic, partial, null) }
    }

    @Test
    fun aNewVersionDownloadsOnlyWhatChangedAndReusesTheRest() {
        val installer = SpeechModelInstaller(root)
        install(served("v1"), installer)
        val next = served("v2", override = mapOf("voice.bin" to blob(77, 500)))
        val plan = SpeechModelPlan.make(SpeechEngine.Supertonic, next.manifest(), installer.installed(SpeechEngine.Supertonic))
        assertEquals(listOf("voice.bin"), plan.toDownload.map { it.name })
        assertEquals(500L, plan.downloadBytes)
        assertFalse(plan.isUpToDate)
        installer.install(plan, next, { false }) {}
        assertEquals(listOf("voice.bin" to 0L), next.downloads)
        assertEquals("v2", installer.installed(SpeechEngine.Supertonic)?.version)
        assertEquals(500L, File(installer.folder(SpeechEngine.Supertonic), "voice.bin").length())
    }

    @Test
    fun stagingOfAnotherVersionStartsClean() {
        val installer = SpeechModelInstaller(root)
        val staging = File(root, ".staging/supertonic").also { it.mkdirs() }
        File(staging, ".version").writeText("old")
        // Same size as the new file, other bytes: it must not be taken for it.
        File(staging, "tts.json").writeBytes(ByteArray(400) { 5 })
        val transport = served("v1")
        install(transport, installer)
        assertEquals(transport.files.getValue("tts.json").toList(), File(installer.folder(SpeechEngine.Supertonic), "tts.json").readBytes().toList())
    }

    @Test
    fun theSwapLeavesNoStagingOrTrashAndTheOldFolderIsGone() {
        val installer = SpeechModelInstaller(root)
        install(served("v1"), installer)
        File(installer.folder(SpeechEngine.Supertonic), "stale.txt").writeText("old")
        install(served("v2", seed = 9), installer)
        assertFalse(File(installer.folder(SpeechEngine.Supertonic), "stale.txt").exists())
        assertFalse(File(root, ".staging/supertonic").exists())
        assertFalse(File(root, ".trash").exists())
        assertEquals("v2", installer.installed(SpeechEngine.Supertonic)?.version)
    }

    @Test
    fun cancelledInstallLeavesTheLiveFolderAlone() {
        val installer = SpeechModelInstaller(root)
        install(served("v1"), installer)
        var calls = 0
        assertFailsWith<CancellationException> { install(served("v2", seed = 4), installer, cancelled = { ++calls > 2 }) }
        assertEquals("v1", installer.installed(SpeechEngine.Supertonic)?.version)
    }

    @Test
    fun aTruncatedFileMakesTheInstallInvalidAndRemovalClearsEverything() {
        val installer = SpeechModelInstaller(root)
        install(served("v1"), installer)
        File(installer.folder(SpeechEngine.Supertonic), "voice.bin").writeBytes(ByteArray(3))
        assertNull(installer.installed(SpeechEngine.Supertonic))
        installer.removeAll()
        assertEquals(0L, installer.diskBytes())
    }

    @Test
    fun theManifestKeepsKnownEnginesAndIgnoresUnknownFields() {
        val text = """{"engines":[{"id":"future","version":"1","files":[],"extra":1},{"id":"kokoro-zh","version":"3","files":[{"name":"voices.bin","size":5,"sha256":"ab"}]}],"note":"x"}"""
        val manifest = assertNotNull(SpeechModelManifest.parse(text))
        assertNull(manifest.entry(SpeechEngine.Supertonic))
        assertEquals("3", manifest.entry(SpeechEngine.KokoroChinese)?.version)
        assertNull(SpeechModelManifest.parse("not json"))
    }
}
