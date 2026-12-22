package app.mokun.companion.automations

import android.icu.text.DateFormat
import android.icu.text.RelativeDateTimeFormatter
import android.icu.text.RelativeDateTimeFormatter.Direction
import android.icu.text.RelativeDateTimeFormatter.RelativeUnit
import android.icu.util.ULocale
import java.time.Instant
import java.time.ZoneId
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** When a run ended, in the words of the UI language ("2 hours ago", "yesterday"), and when the next one starts, in local time. */
object RunAge {
    fun ago(thenMillis: Long, nowMillis: Long, locale: Locale): String {
        val formatter = RelativeDateTimeFormatter.getInstance(ULocale.forLocale(locale))
        val seconds = ((nowMillis - thenMillis) / MILLIS).coerceAtLeast(0)
        return when {
            seconds < MINUTE -> formatter.format(Direction.PLAIN, RelativeDateTimeFormatter.AbsoluteUnit.NOW)
            seconds < HOUR -> formatter.format((seconds / MINUTE).toDouble(), Direction.LAST, RelativeUnit.MINUTES)
            seconds < DAY -> formatter.format((seconds / HOUR).toDouble(), Direction.LAST, RelativeUnit.HOURS)
            seconds < 2 * DAY -> formatter.format(Direction.LAST, RelativeDateTimeFormatter.AbsoluteUnit.DAY)
            seconds < WEEK -> formatter.format((seconds / DAY).toDouble(), Direction.LAST, RelativeUnit.DAYS)
            else -> date(thenMillis, locale, ZoneId.systemDefault())
        }
    }

    /** An abbreviated date and a short time in the zone of the phone. */
    fun nextRun(millis: Long, locale: Locale, zone: ZoneId): String {
        val format = DateFormat.getInstanceForSkeleton("MMMdjm", ULocale.forLocale(locale))
        format.timeZone = android.icu.util.TimeZone.getTimeZone(TimeZone.getTimeZone(zone).id)
        return format.format(Date.from(Instant.ofEpochMilli(millis)))
    }

    private fun date(millis: Long, locale: Locale, zone: ZoneId): String {
        val format = DateFormat.getInstanceForSkeleton("yMMMd", ULocale.forLocale(locale))
        format.timeZone = android.icu.util.TimeZone.getTimeZone(TimeZone.getTimeZone(zone).id)
        return format.format(Date(millis))
    }

    private const val MILLIS = 1_000L
    private const val MINUTE = 60L
    private const val HOUR = 3_600L
    private const val DAY = 86_400L
    private const val WEEK = 7 * DAY
}
