package app.mokun.companion.automations

import android.icu.text.DateFormat
import android.icu.text.RelativeDateTimeFormatter
import android.icu.text.DisplayContext
import android.icu.text.RelativeDateTimeFormatter.AbsoluteUnit
import android.icu.text.RelativeDateTimeFormatter.Direction
import android.icu.text.RelativeDateTimeFormatter.RelativeUnit
import android.icu.util.ULocale
import java.time.Instant
import java.time.ZoneId
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** When something happened, in the words of the UI language ("2 hours ago", "yesterday", "last month"), and when the next run starts, in local time. */
object RunAge {
    /** [abbreviated] gives the short forms ("2 hr. ago"). */
    fun ago(thenMillis: Long, nowMillis: Long, locale: Locale, abbreviated: Boolean = false): String {
        val formatter = if (abbreviated) {
            RelativeDateTimeFormatter.getInstance(ULocale.forLocale(locale), null, RelativeDateTimeFormatter.Style.SHORT, DisplayContext.CAPITALIZATION_NONE)
        } else {
            RelativeDateTimeFormatter.getInstance(ULocale.forLocale(locale), null, RelativeDateTimeFormatter.Style.LONG, DisplayContext.CAPITALIZATION_NONE)
        }
        val seconds = ((nowMillis - thenMillis) / MILLIS).coerceAtLeast(0)
        val days = seconds / DAY
        return when {
            seconds < MINUTE -> formatter.format(Direction.PLAIN, AbsoluteUnit.NOW)
            seconds < HOUR -> formatter.format((seconds / MINUTE).toDouble(), Direction.LAST, RelativeUnit.MINUTES)
            seconds < DAY -> formatter.format((seconds / HOUR).toDouble(), Direction.LAST, RelativeUnit.HOURS)
            days < 2 -> formatter.format(Direction.LAST, AbsoluteUnit.DAY)
            days < DAYS_IN_WEEK -> formatter.format(days.toDouble(), Direction.LAST, RelativeUnit.DAYS)
            days < 2 * DAYS_IN_WEEK -> formatter.format(Direction.LAST, AbsoluteUnit.WEEK)
            days < DAYS_IN_MONTH -> formatter.format((days / DAYS_IN_WEEK).toDouble(), Direction.LAST, RelativeUnit.WEEKS)
            days < 2 * DAYS_IN_MONTH -> formatter.format(Direction.LAST, AbsoluteUnit.MONTH)
            days < DAYS_IN_YEAR -> formatter.format((days / DAYS_IN_MONTH).toDouble(), Direction.LAST, RelativeUnit.MONTHS)
            days < 2 * DAYS_IN_YEAR -> formatter.format(Direction.LAST, AbsoluteUnit.YEAR)
            else -> formatter.format((days / DAYS_IN_YEAR).toDouble(), Direction.LAST, RelativeUnit.YEARS)
        }
    }

    /** An abbreviated date and a short time in the zone of the phone. */
    fun nextRun(millis: Long, locale: Locale, zone: ZoneId): String {
        val format = DateFormat.getInstanceForSkeleton("MMMdjm", ULocale.forLocale(locale))
        format.timeZone = android.icu.util.TimeZone.getTimeZone(TimeZone.getTimeZone(zone).id)
        return format.format(Date.from(Instant.ofEpochMilli(millis)))
    }

    private const val MILLIS = 1_000L
    private const val MINUTE = 60L
    private const val HOUR = 3_600L
    private const val DAY = 86_400L
    private const val DAYS_IN_WEEK = 7L
    private const val DAYS_IN_MONTH = 30L
    private const val DAYS_IN_YEAR = 365L
}
