package app.mokun.companion.offline

import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OfflineFilesTest {
    private val dir: File = createTempDirectory("offline-files").toFile()

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun files(budget: Long = 1_000_000) = OfflineFiles(File(dir, "host-a"), budget).also { it.prepare() }

    @Test
    fun `a write is read back whole and leaves no temporary file`() {
        val files = files()
        assertTrue(files.write("messages/a.json", "hello".toByteArray()))
        assertContentEquals("hello".toByteArray(), files.read("messages/a.json"))
        assertTrue(files.write("messages/a.json", "second".toByteArray()))
        assertEquals("second", files.read("messages/a.json")?.decodeToString())
        assertEquals(listOf("messages/a.json"), files.paths())
        assertEquals(listOf("a.json"), File(dir, "host-a/messages").list()!!.toList())
    }

    @Test
    fun `a path that leaves the folder is refused`() {
        val files = files()
        assertFalse(files.write("../escape.txt", byteArrayOf(1)))
        assertFalse(files.write("messages/../../escape.txt", byteArrayOf(1)))
        assertFalse(File(dir, "escape.txt").exists())
        assertNull(files.read("../host-a/../x"))
    }

    @Test
    fun `a killed write leaves a temporary file that the next start removes`() {
        val files = files()
        files.write("a.json", byteArrayOf(1))
        File(dir, "host-a/.tmp-dead").writeBytes(byteArrayOf(9, 9))
        assertEquals(listOf("a.json"), files.paths())
        files.prepare()
        assertFalse(File(dir, "host-a/.tmp-dead").exists())
    }

    @Test
    fun `the budget drops the least recently used file and never the outbox`() {
        val files = files(budget = 250)
        files.write("outbox.json", ByteArray(100))
        files.write("messages/old.json", ByteArray(100))
        File(dir, "host-a/messages/old.json").setLastModified(1_000)
        File(dir, "host-a/outbox.json").setLastModified(500)
        files.write("messages/new.json", ByteArray(100))
        assertFalse(files.exists("messages/old.json"))
        assertTrue(files.exists("messages/new.json"))
        assertTrue(files.exists("outbox.json"))
        assertEquals(200, files.totalBytes())
    }

    @Test
    fun `reading counts as use so a chat that is opened outlives older ones`() {
        val files = files(budget = 250)
        files.write("messages/a.json", ByteArray(100))
        files.write("messages/b.json", ByteArray(100))
        File(dir, "host-a/messages/a.json").setLastModified(1_000)
        File(dir, "host-a/messages/b.json").setLastModified(2_000)
        files.read("messages/a.json")
        files.write("messages/c.json", ByteArray(100))
        assertTrue(files.exists("messages/a.json"))
        assertFalse(files.exists("messages/b.json"))
    }

    @Test
    fun `peek and head do not count as use`() {
        val files = files()
        files.write("a.json", "abcdef".toByteArray())
        File(dir, "host-a/a.json").setLastModified(1_000)
        assertEquals("abc", files.head("a.json", 3)?.decodeToString())
        files.peek("a.json")
        assertEquals(1_000, files.touchedAt("a.json"))
    }

    @Test
    fun `purge deletes the whole computer`() {
        val files = files()
        files.write("a.json", byteArrayOf(1))
        files.purge()
        assertFalse(File(dir, "host-a").exists())
        assertNull(files.read("a.json"))
    }
}
