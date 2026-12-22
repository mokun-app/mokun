package app.mokun.companion.files

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.LruCache
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import app.mokun.client.api.Fetched
import app.mokun.companion.chat.composer.AndroidImageCodec
import app.mokun.companion.chat.markdown.ChatImageSource
import kotlin.math.max
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Pictures decoded no larger than a phone screen shows sharply. */
internal object PictureDecoder {
    /** The longest side of a decoded picture: a large chart costs a screen-sized bitmap, not its full resolution. */
    const val MAX_EDGE = 2048

    /** [bytes] as a bitmap whose long side is at most [maxEdge]; null when they are no picture. Runs off the main thread. */
    fun decode(bytes: ByteArray, maxEdge: Int = MAX_EDGE): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val edge = max(bounds.outWidth, bounds.outHeight)
        if (edge <= 0) return null
        val options = BitmapFactory.Options().apply { inSampleSize = AndroidImageCodec.sampleSize(edge, maxEdge) }
        val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        val decodedEdge = max(decoded.width, decoded.height)
        if (decodedEdge <= maxEdge) return decoded
        val scale = maxEdge.toFloat() / decodedEdge
        val scaled = Bitmap.createScaledBitmap(decoded, (decoded.width * scale).toInt().coerceAtLeast(1), (decoded.height * scale).toInt().coerceAtLeast(1), true)
        if (scaled !== decoded) decoded.recycle()
        return scaled
    }
}

/**
 * The pictures of the chat's answers. A file of the chat comes from the computer over the pinned
 * connection; a remote address is fetched only because a person asked for it, by a client that carries
 * no token. Decoded pictures stay in a cache bounded by bytes, shared by every chat.
 */
internal class PinnedChatImages(
    private val files: ChatFiles,
    private val remote: RemoteImageLoader = RemoteImageLoader.Default,
) : ChatImageSource {
    override suspend fun chatFile(ref: String): ImageBitmap? {
        val key = files.sessionId + "\u0000" + ref
        cache.get(key)?.let { return it.asImageBitmap() }
        val bytes = (files.bytes(ref, MAX_PICTURE_BYTES) as? Fetched.Done)?.value ?: return null
        return decoded(key, bytes)
    }

    override suspend fun remote(url: String): ImageBitmap? {
        val key = "remote\u0000$url"
        cache.get(key)?.let { return it.asImageBitmap() }
        val bytes = remote.load(url) ?: return null
        return decoded(key, bytes)
    }

    private suspend fun decoded(key: String, bytes: ByteArray): ImageBitmap? {
        val bitmap = withContext(Dispatchers.Default) { PictureDecoder.decode(bytes) } ?: return null
        cache.put(key, bitmap)
        return bitmap.asImageBitmap()
    }

    companion object {
        /** Largest picture file read for an answer. */
        const val MAX_PICTURE_BYTES: Long = 8_000_000

        /** A screenful of answers with a few pictures each, at screen-sized bitmaps. */
        const val CACHE_BYTES = 48 * 1024 * 1024

        private val cache = object : LruCache<String, Bitmap>(CACHE_BYTES) {
            override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
        }

        /** Empties the memory cache: the system is short of memory. */
        fun trim() = cache.evictAll()
    }
}
