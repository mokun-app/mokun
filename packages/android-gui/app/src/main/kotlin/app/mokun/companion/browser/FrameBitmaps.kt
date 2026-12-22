package app.mokun.companion.browser

import android.graphics.Bitmap
import android.graphics.BitmapFactory

/**
 * Decodes pictures into two bitmaps in turn: one is on screen while the other is written, so a page that keeps
 * its size costs no allocation per frame. Call [decode] from one background coroutine at a time.
 */
class FrameBitmaps(private val decodeBounds: (ByteArray) -> Pair<Int, Int>? = ::boundsOf, private val decodeInto: (ByteArray, Bitmap?) -> Bitmap? = ::decodeWith) {
    private val spare = arrayOfNulls<Bitmap>(2)
    private var next = 0

    fun decode(bytes: ByteArray): Bitmap? {
        val (w, h) = decodeBounds(bytes) ?: return null
        val reuse = spare[next]?.takeIf { it.isMutable && it.width == w && it.height == h }
        val bitmap = decodeInto(bytes, reuse) ?: return null
        spare[next] = bitmap
        next = 1 - next
        return bitmap
    }

    private companion object {
        fun boundsOf(bytes: ByteArray): Pair<Int, Int>? {
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            return if (options.outWidth > 0 && options.outHeight > 0) options.outWidth to options.outHeight else null
        }

        fun decodeWith(bytes: ByteArray, reuse: Bitmap?): Bitmap? {
            val options = BitmapFactory.Options().apply { inMutable = true; inBitmap = reuse }
            return runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) }.getOrNull()
        }
    }
}
