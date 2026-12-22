package app.mokun.kit.share

import kotlinx.serialization.Serializable

/** What a batch folder holds, written last: a folder without it is a copy that never finished. */
@Serializable
public data class ShareManifest(
    val createdAt: Long,
    val text: String = "",
    val files: List<ShareFileRecord> = emptyList(),
    /** Items left out: too many, too large, or unreadable. */
    val skipped: Int = 0,
    val v: Int = 1,
) {
    val isEmpty: Boolean get() = text.isBlank() && files.isEmpty()
}

@Serializable
public data class ShareFileRecord(val name: String, val mimeType: String? = null, val bytes: Long)
