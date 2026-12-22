package app.mokun.companion.share

import app.mokun.companion.chat.composer.PickedItem
import app.mokun.companion.files.readStart
import java.io.File
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A copied share file as the composer's attachment preparation reads it. */
internal class SharedFile(private val file: File, override val mimeType: String?) : PickedItem {
    override val name: String = file.name
    override val declaredBytes: Long? = file.length()

    override suspend fun read(limit: Long): ByteArray? = withContext(Dispatchers.IO) {
        runCatching { file.readStart((limit + 1).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()) }.getOrNull()
    }
}

/** The pending share as the composer takes it: the text for the field, the pictures, and the other files. */
internal class ShareDraft(val text: String, val photos: List<PickedItem>, val documents: List<PickedItem>, val skipped: Int)

internal fun ShareInbox.draftOf(share: PendingShare): ShareDraft {
    val items = share.manifest.files.mapNotNull { record -> file(share.id, record.name)?.let { SharedFile(it, record.mimeType) } }
    val (photos, documents) = items.partition { it.mimeType?.startsWith("image/") == true }
    return ShareDraft(share.manifest.text, photos, documents, share.manifest.skipped + share.manifest.files.size - items.size)
}
