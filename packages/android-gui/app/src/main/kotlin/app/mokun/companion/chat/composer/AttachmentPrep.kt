package app.mokun.companion.chat.composer

/** What a picker handed over, before anything is read. */
internal interface PickedItem {
    val name: String

    val mimeType: String?

    /** The size the provider states; null when it does not say. */
    val declaredBytes: Long?

    /** At most [limit] + 1 bytes, so an oversize file is told by its length without being held whole; null when unreadable. */
    suspend fun read(limit: Long): ByteArray?
}

/** The picture work, done by the platform's decoder. */
internal interface ImageCodec {
    /** The long edge in pixels, read from the header; null when this is no picture the decoder reads. */
    fun longEdge(bytes: ByteArray): Int?

    /** Whether the picture carries a place (EXIF). */
    fun hasLocation(bytes: ByteArray): Boolean

    /** Turned upright, cut to [maxEdge] on its long edge and encoded as JPEG without any metadata; null when unreadable. */
    fun toJpeg(bytes: ByteArray, maxEdge: Int, quality: Int): ByteArray?
}

internal sealed interface Prepared {
    data class Ready(val filename: String, val bytes: ByteArray) : Prepared

    data class Failed(val notice: ComposerNotice) : Prepared
}

/**
 * How a picked file or photo becomes the payload of `attach`, as on the iPhone: limits are checked before
 * the bytes are read, a photo leaves as JPEG at most 2048 px on its long edge, a picture the model reads
 * as it is stays as it is, and a place in the picture never leaves the phone.
 */
internal class AttachmentPrep(private val codec: ImageCodec) {
    /** A photo from the picker or the camera: always the photo path. */
    suspend fun photo(item: PickedItem, filename: String): Prepared {
        item.declaredBytes?.takeIf(AttachmentLimits::isOversize)?.let { return Prepared.Failed(ComposerNotice.FileTooLarge(item.name, it)) }
        val raw = item.read(AttachmentLimits.MAX_INLINE_BYTES) ?: return Prepared.Failed(ComposerNotice.PhotoUnreadable(0))
        val jpeg = codec.toJpeg(raw, AttachmentLimits.MAX_LONG_EDGE, AttachmentLimits.JPEG_QUALITY) ?: return Prepared.Failed(ComposerNotice.PhotoNotEncoded)
        return Prepared.Ready(filename, jpeg)
    }

    /** A file from the document picker, a paste or a drop. */
    suspend fun file(item: PickedItem): Prepared {
        item.declaredBytes?.takeIf(AttachmentLimits::isOversize)?.let { return Prepared.Failed(ComposerNotice.FileTooLarge(item.name, it)) }
        val data = item.read(AttachmentLimits.MAX_INLINE_BYTES) ?: return Prepared.Failed(ComposerNotice.FileUnreadable(item.name))
        if (AttachmentLimits.isOversize(data.size.toLong())) return Prepared.Failed(ComposerNotice.FileTooLarge(item.name, data.size.toLong()))
        if (!ImagePlan.isRaster(item.name, item.mimeType)) return Prepared.Ready(item.name, data)
        val edge = codec.longEdge(data)
        if (ImagePlan.leavesAsIs(item.name, edge, codec.hasLocation(data))) return Prepared.Ready(item.name, data)
        val jpeg = codec.toJpeg(data, AttachmentLimits.MAX_LONG_EDGE, AttachmentLimits.JPEG_QUALITY) ?: return Prepared.Ready(item.name, data)
        return Prepared.Ready(item.name.substringBeforeLast('.', item.name) + ".jpg", jpeg)
    }
}

/** Which files go through the picture path; the rule of the iPhone, by type or extension. */
internal object ImagePlan {
    private val rasterExtensions = setOf("jpg", "jpeg", "png", "webp", "heic", "heif", "tif", "tiff", "bmp", "avif")

    /** Formats the model reads as they are, at a size it reads. */
    private val readableExtensions = setOf("jpg", "jpeg", "png", "webp")

    /** A picture the photo path may change: a vector or an animation is never touched. */
    fun isRaster(name: String, mimeType: String?): Boolean {
        val mime = mimeType?.lowercase()
        if (mime == "image/svg+xml" || mime == "image/gif") return false
        val ext = extension(name)
        if (ext == "svg" || ext == "gif") return false
        return mime?.startsWith("image/") == true || ext in rasterExtensions
    }

    /** A readable format at most 2048 px on its long edge, with no place in it, goes as it is; a picture whose header is unreadable takes the photo path. */
    fun leavesAsIs(name: String, longEdge: Int?, hasLocation: Boolean): Boolean {
        if (hasLocation) return false
        if (extension(name) !in readableExtensions) return false
        return longEdge != null && longEdge <= AttachmentLimits.MAX_LONG_EDGE
    }

    private fun extension(name: String): String = name.substringAfterLast('.', "").lowercase()
}
