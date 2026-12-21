package app.mokun.companion.chat.composer

import android.content.ContentResolver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.provider.OpenableColumns
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The decoder of the platform: pictures are read, turned upright and cut here, and leave without EXIF. */
internal object AndroidImageCodec : ImageCodec {
    override fun longEdge(bytes: ByteArray): Int? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        return max(bounds.outWidth, bounds.outHeight).takeIf { bounds.outWidth > 0 && bounds.outHeight > 0 }
    }

    override fun hasLocation(bytes: ByteArray): Boolean =
        runCatching { ExifInterface(ByteArrayInputStream(bytes)).getLatLong(FloatArray(2)) }.getOrDefault(false)

    override fun toJpeg(bytes: ByteArray, maxEdge: Int, quality: Int): ByteArray? {
        val edge = longEdge(bytes) ?: return null
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSize(edge, maxEdge) }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        val upright = runCatching { orientation(bytes) }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
        val matrix = Matrix().apply { applyOrientation(upright) }
        val decodedEdge = max(decoded.width, decoded.height)
        if (decodedEdge > maxEdge) matrix.postScale(maxEdge.toFloat() / decodedEdge, maxEdge.toFloat() / decodedEdge)
        val shaped = Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
        if (shaped !== decoded) decoded.recycle()
        val out = ByteArrayOutputStream()
        val ok = shaped.compress(Bitmap.CompressFormat.JPEG, quality, out)
        shaped.recycle()
        return out.toByteArray().takeIf { ok }
    }

    /** The largest power of two that keeps the decoded long edge at or above the target. */
    internal fun sampleSize(edge: Int, maxEdge: Int): Int {
        var sample = 1
        while (edge / (sample * 2) >= maxEdge) sample *= 2
        return sample
    }

    private fun orientation(bytes: ByteArray): Int =
        ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)

    private fun Matrix.applyOrientation(orientation: Int) {
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> { postRotate(90f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> { postRotate(270f); postScale(-1f, 1f) }
            ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
        }
    }
}

/** A document, photo or paste the system handed over as a content address. */
internal class PickedUri(private val resolver: ContentResolver, private val uri: Uri) : PickedItem {
    private val columns: Pair<String?, Long?> by lazy {
        runCatching {
            resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
                if (!cursor.moveToFirst()) return@use null
                val name = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME).takeIf { it >= 0 }?.let(cursor::getString)
                val size = cursor.getColumnIndex(OpenableColumns.SIZE).takeIf { it >= 0 && !cursor.isNull(it) }?.let(cursor::getLong)
                name to size
            }
        }.getOrNull() ?: (null to null)
    }

    override val name: String get() = columns.first ?: uri.lastPathSegment?.substringAfterLast('/') ?: "file"

    override val mimeType: String? get() = runCatching { resolver.getType(uri) }.getOrNull()

    override val declaredBytes: Long? get() = columns.second

    override suspend fun read(limit: Long): ByteArray? = withContext(Dispatchers.IO) {
        runCatching {
            resolver.openInputStream(uri)?.use { input ->
                val out = ByteArrayOutputStream()
                val buffer = ByteArray(BUFFER)
                var left = limit + 1
                while (left > 0) {
                    val n = input.read(buffer, 0, minOf(buffer.size.toLong(), left).toInt())
                    if (n < 0) break
                    out.write(buffer, 0, n)
                    left -= n
                }
                out.toByteArray()
            }
        }.getOrNull()
    }

    private companion object {
        const val BUFFER = 64 * 1024
    }
}
