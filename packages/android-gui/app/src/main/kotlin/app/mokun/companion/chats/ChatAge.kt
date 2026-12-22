package app.mokun.companion.chats

import android.icu.text.DateFormat
import android.icu.text.RelativeDateTimeFormatter
import android.icu.util.ULocale
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** The formats of a count of minutes, hours and days ("%dm"), as short as the other clients write them. */
data class AgeUnits(val minutes: String, val hours: String, val days: String)

/** The quiet trailing age of a chat row: "now", "5m", "2h", "3d", then a short date, in the UI language's own formats. */
object ChatAge {
    fun text(thenMillis: Long, nowMillis: Long, zone: ZoneId, locale: Locale, units: AgeUnits): String {
        val ulocale = ULocale.forLocale(locale)
        val seconds = (nowMillis - thenMillis) / MILLIS_PER_SECOND
        if (seconds < SECONDS_PER_MINUTE) {
            return RelativeDateTimeFormatter.getInstance(ulocale).format(
                RelativeDateTimeFormatter.Direction.PLAIN, RelativeDateTimeFormatter.AbsoluteUnit.NOW,
            )
        }
        val days = ChronoUnit.DAYS.between(dayOf(thenMillis, zone), dayOf(nowMillis, zone))
        if (days <= RECENT_DAYS) {
            return when {
                seconds < SECONDS_PER_HOUR -> units.minutes.format(locale, seconds / SECONDS_PER_MINUTE)
                seconds < SECONDS_PER_DAY -> units.hours.format(locale, seconds / SECONDS_PER_HOUR)
                else -> units.days.format(locale, maxOf(days, 1L))
            }
        }
        val sameYear = dayOf(thenMillis, zone).year == dayOf(nowMillis, zone).year
        val format = DateFormat.getInstanceForSkeleton(if (sameYear) "MMMd" else "yyMMMd", ulocale)
        format.timeZone = android.icu.util.TimeZone.getTimeZone(TimeZone.getTimeZone(zone).id)
        return format.format(Date(thenMillis))
    }

    private fun dayOf(millis: Long, zone: ZoneId): LocalDate = Instant.ofEpochMilli(millis).atZone(zone).toLocalDate()

    private const val MILLIS_PER_SECOND = 1000L
    private const val SECONDS_PER_MINUTE = 60L
    private const val SECONDS_PER_HOUR = 3600L
    private const val SECONDS_PER_DAY = 86_400L
    private const val RECENT_DAYS = 7L
}
