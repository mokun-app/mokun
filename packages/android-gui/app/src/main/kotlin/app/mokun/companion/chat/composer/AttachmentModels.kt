package app.mokun.companion.chat.composer

import androidx.compose.runtime.Immutable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** The attachment limits, pinned to `contracts/attachment-wire.json`; the host owns the real ones. */
internal object AttachmentLimits {
    /** Largest decoded inline payload the action endpoint accepts. @provenance contract */
    const val MAX_INLINE_BYTES: Long = 36L * 1024 * 1024

    /** @provenance contract */
    const val MAX_PER_MESSAGE: Int = 20

    /** The long edge a photo is cut to, in pixels. @provenance design */
    const val MAX_LONG_EDGE: Int = 2048

    /** JPEG quality of a re-encoded picture, in percent. @provenance design */
    const val JPEG_QUALITY: Int = 85

    fun isOversize(bytes: Long): Boolean = bytes > MAX_INLINE_BYTES
}

/** One chip above the field: a file this phone attached and has not sent yet. */
@Immutable
internal data class AttachmentChip(
    val id: String,
    val label: String,
    val kind: String? = null,
    val mediaClass: String? = null,
    val bytes: Long? = null,
    val limited: Boolean = false,
    /** The host's own sentence about a limited chip, shown on tap. */
    val limitation: String? = null,
) {
    val isImage: Boolean get() = kind == "image" || mediaClass == "image"

    /** The class of glyph the chip carries. */
    val shape: ChipShape
        get() = when {
            isImage -> ChipShape.Image
            mediaClass == "tabular" -> ChipShape.Table
            mediaClass == "archive" -> ChipShape.Archive
            mediaClass == "audio" -> ChipShape.Audio
            mediaClass == "video" -> ChipShape.Video
            else -> ChipShape.Document
        }

    companion object {
        /** A chip from a host row (the `attach` summary or a `state.attachments` entry); null without an id. */
        fun of(row: JsonObject, fallbackLabel: String? = null): AttachmentChip? {
            val id = row.text("id") ?: return null
            val label = row.text("label")?.takeIf { it.isNotEmpty() }
                ?: row.text("originalPath")?.substringAfterLast('/')?.takeIf { it.isNotEmpty() }
                ?: fallbackLabel
                ?: if (row.text("kind") == "image") "image" else "file"
            val limitation = row.obj("limitation")?.text("message")
            return AttachmentChip(
                id = id,
                label = label,
                kind = row.text("kind"),
                mediaClass = row.text("mediaClass"),
                bytes = row.long("bytes"),
                limited = row.text("status") == "limited",
                limitation = limitation?.takeIf { it.isNotEmpty() },
            )
        }

        /** The rows of `state.attachments`; entries without an id are skipped. */
        fun rows(element: JsonArray?): List<AttachmentChip> = element.orEmpty().mapNotNull { (it as? JsonObject)?.let(::of) }
    }
}

internal enum class ChipShape { Image, Document, Table, Archive, Audio, Video }

/** What `attach` came to. */
internal sealed interface AttachOutcome {
    data class Attached(val chip: AttachmentChip) : AttachOutcome

    /** [reason] is the host's own sentence, null when it gave none. */
    data class Rejected(val kind: Why, val reason: String? = null) : AttachOutcome

    enum class Why { TooLarge, NoAnswer, Unreadable, Host }

    companion object {
        /** An `attach` answer: success only with a summary or an id; everything else is a rejection with a reason. */
        fun of(result: JsonElement?, filename: String): AttachOutcome {
            val body = result as? JsonObject ?: return Rejected(Why.Host)
            if (body.flag("success") == true) {
                body.obj("attachment")?.let { AttachmentChip.of(it, filename) }?.let { return Attached(it) }
                body.text("id")?.let { return Attached(AttachmentChip(it, body.text("filename") ?: filename)) }
            }
            return Rejected(Why.Host, body.text("reason") ?: body.text("error"))
        }
    }
}

internal fun JsonElement?.isStaleAsk(): Boolean = (this as? JsonObject)?.text("error") == "stale_ask"

internal fun stringArray(values: List<String>): JsonArray = JsonArray(values.map(::JsonPrimitive))
