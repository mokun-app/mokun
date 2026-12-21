package app.mokun.companion.chat.info

import android.content.Context
import android.text.format.DateUtils
import java.util.Locale

/** Times and sizes the sheet words in digits, so they read the same in every language. */
object InfoFormat {
    private const val MS = 1000L
    private const val MINUTE = 60L
    private const val HOUR = 3600L

    /** `m:ss`, or `h:mm:ss` past an hour. */
    fun duration(ms: Long): String {
        val total = (ms.coerceAtLeast(0) / MS)
        val h = total / HOUR
        val m = total % HOUR / MINUTE
        val s = total % MINUTE
        return if (h > 0) String.format(Locale.ROOT, "%d:%02d:%02d", h, m, s) else String.format(Locale.ROOT, "%d:%02d", m, s)
    }

    /** How long ago [thenMs] was, in the phone's language and the system's own short wording. */
    fun age(context: Context, thenMs: Long, nowMs: Long): String =
        DateUtils.getRelativeTimeSpanString(thenMs, nowMs, DateUtils.MINUTE_IN_MILLIS, DateUtils.FORMAT_ABBREV_RELATIVE).toString()
}
