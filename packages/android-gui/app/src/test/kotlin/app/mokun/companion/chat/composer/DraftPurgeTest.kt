package app.mokun.companion.chat.composer

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import java.io.File
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel

class DraftPurgeTest {
    private val dir: File = createTempDirectory("drafts").toFile()
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val drafts = DataStoreDrafts(PreferenceDataStoreFactory.create(scope = scope) { File(dir, "composer.preferences_pb") })
    private val files = DirectoryDraftFiles(File(dir, "files"))

    @AfterTest
    fun cleanUp() {
        scope.cancel()
        dir.deleteRecursively()
    }

    @Test
    fun `removing a computer takes its drafts and their files, and no other computer's`() = blocking {
        val gone = files.keep("draft-a", "plan.txt", byteArrayOf(1))
        val kept = files.keep("draft-b", "list.txt", byteArrayOf(2))
        drafts.save("h1", "draft-a", DraftRecord(text = "buy seeds", files = listOf(gone)))
        drafts.save("h10", "draft-b", DraftRecord(text = "water plants", files = listOf(kept)))
        drafts.purge("h1").forEach { files.delete(it) }
        assertTrue(drafts.load("h1", "draft-a").isEmpty)
        assertFalse(File(gone.path).exists())
        assertEquals("water plants", drafts.load("h10", "draft-b").text)
        assertTrue(File(kept.path).exists())
    }
}
