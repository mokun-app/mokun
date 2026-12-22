package app.mokun.companion.share

import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking

class ShareInboxTest {
    private val dir: File = createTempDirectory("share").toFile()
    private var now = System.currentTimeMillis()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun inbox() = ShareInbox(File(dir, "inbox"), Dispatchers.IO) { now }

    private fun bytes(name: String?, mime: String?, content: String = "data", declared: Long? = null) =
        ShareSource(name, mime, declared ?: content.length.toLong()) { ByteArrayInputStream(content.toByteArray()) }

    private fun blocking(block: suspend () -> Unit) = runBlocking(Dispatchers.IO) { block() }

    @Test
    fun `text and files are copied at once and survive a restart`() = blocking {
        val first = inbox()
        val kept = assertNotNull(first.store("Subject", "see this", listOf(bytes("a.pdf", "application/pdf", "pdf-bytes"))))
        assertEquals("Subject\nsee this", kept.manifest.text)
        assertEquals("pdf-bytes", first.file(kept.id, "a.pdf")?.readText())
        val reopened = inbox().also { it.load() }
        assertEquals(kept.id, reopened.pending.value?.id)
        assertEquals(listOf("a.pdf"), reopened.pending.value?.manifest?.files?.map { it.name })
    }

    @Test
    fun `a name that tries to leave the batch folder is made safe`() = blocking {
        val kept = assertNotNull(inbox().store(null, null, listOf(bytes("../../etc/passwd", "text/plain"), bytes("..", null))))
        val names = kept.manifest.files.map { it.name }
        assertTrue(names.none { '/' in it || it.startsWith("..") })
        assertEquals(2, names.size)
        assertTrue(File(dir, "inbox").walkTopDown().all { it.canonicalPath.startsWith(File(dir, "inbox").canonicalPath) })
    }

    @Test
    fun `two files of one name keep both`() = blocking {
        val kept = assertNotNull(inbox().store(null, null, listOf(bytes("photo.jpg", "image/jpeg", "one"), bytes("photo.jpg", "image/jpeg", "two"))))
        assertEquals(listOf("photo.jpg", "photo 2.jpg"), kept.manifest.files.map { it.name })
    }

    @Test
    fun `more than twenty files keep twenty and count the rest`() = blocking {
        val kept = assertNotNull(inbox().store(null, null, (1..23).map { bytes("f$it.txt", "text/plain") }))
        assertEquals(20, kept.manifest.files.size)
        assertEquals(3, kept.manifest.skipped)
    }

    @Test
    fun `a file over the limit is dropped whether or not the sender said so`() = blocking {
        val endless = object : InputStream() {
            override fun read() = 0
            override fun read(b: ByteArray, off: Int, len: Int) = len
        }
        val kept = assertNotNull(
            inbox().store(
                null, "text stays",
                listOf(ShareSource("huge.bin", null, 40L * 1024 * 1024) { endless }, ShareSource("liar.bin", null, 10) { endless }, bytes("ok.txt", "text/plain")),
            ),
        )
        assertEquals(listOf("ok.txt"), kept.manifest.files.map { it.name })
        assertEquals(2, kept.manifest.skipped)
        assertEquals(listOf("ok.txt"), File(dir, "inbox/${kept.id}/files").list()?.toList())
    }

    @Test
    fun `nothing readable and no text keeps nothing`() = blocking {
        val box = inbox()
        assertNull(box.store(null, "  ", listOf(ShareSource("x", null, null) { null })))
        assertEquals(0, File(dir, "inbox").listFiles()?.size)
        assertNull(box.pending.value)
    }

    @Test
    fun `releasing deletes the copies and a day later the leftovers go`() = blocking {
        val box = inbox()
        val a = assertNotNull(box.store(null, "a", emptyList()))
        box.release(a.id)
        assertFalse(File(dir, "inbox/${a.id}").exists())
        assertNull(box.pending.value)
        val b = assertNotNull(box.store(null, "b", listOf(bytes("b.txt", "text/plain"))))
        now += 24L * 60 * 60 * 1000 - 1
        box.sweepNow()
        assertTrue(File(dir, "inbox/${b.id}").exists())
        now += 2
        box.sweepNow()
        assertFalse(File(dir, "inbox/${b.id}").exists())
        assertNull(box.pending.value)
    }

    @Test
    fun `a damaged manifest or a stray folder is swept and never shown`() = blocking {
        val root = File(dir, "inbox").also { it.mkdirs() }
        File(root, "not-a-batch").mkdirs()
        val broken = File(root, "5f0e6c1e-0000-4000-8000-000000000001").also { it.mkdirs() }
        File(broken, "manifest.json").writeText("{ nope")
        val box = inbox()
        box.load()
        assertNull(box.pending.value)
        now += 25L * 60 * 60 * 1000
        box.sweepNow()
        assertFalse(broken.exists())
    }

    @Test
    fun `a batch id that is not a uuid reaches no file`() = blocking {
        val box = inbox()
        assertNull(box.file("../x", "y"))
        val kept = assertNotNull(box.store(null, null, listOf(bytes("a.txt", "text/plain"))))
        assertNull(box.file(kept.id, "../manifest.json"))
        assertNotNull(box.file(kept.id, "a.txt"))
    }

    @Test
    fun `the draft sorts pictures from other files`() = blocking {
        val box = inbox()
        val kept = assertNotNull(box.store(null, "hi", listOf(bytes("p.png", "image/png"), bytes("d.pdf", "application/pdf"))))
        val draft = box.draftOf(kept)
        assertEquals("hi", draft.text)
        assertEquals(listOf("p.png"), draft.photos.map { it.name })
        assertEquals(listOf("d.pdf"), draft.documents.map { it.name })
        assertEquals("data", draft.documents.single().read(100)?.decodeToString())
    }
}
