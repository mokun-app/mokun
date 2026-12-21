package app.mokun.companion.chats

import android.icu.text.DateFormat
import android.icu.text.MeasureFormat
import android.icu.text.RelativeDateTimeFormatter
import android.icu.util.Measure
import android.icu.util.MeasureUnit
import android.icu.util.ULocale
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/** The quiet trailing age of a chat row: "now", "5m", "2h", "3d", then a short date, in the UI language's own formats. */
object ChatAge {
    fun text(thenMillis: Long, nowMillis: Long, zone: ZoneId, locale: Locale): String {
        val ulocale = ULocale.forLocale(locale)
        val seconds = (nowMillis - thenMillis) / MILLIS_PER_SECOND
        if (seconds < SECONDS_PER_MINUTE) {
            return RelativeDateTimeFormatter.getInstance(ulocale).format(
                RelativeDateTimeFormatter.Direction.PLAIN, RelativeDateTimeFormatter.AbsoluteUnit.NOW,
            )
        }
        val days = ChronoUnit.DAYS.between(dayOf(thenMillis, zone), dayOf(nowMillis, zone))
        if (days <= RECENT_DAYS) {
            val measure = when {
                seconds < SECONDS_PER_HOUR -> Measure(seconds / SECONDS_PER_MINUTE, MeasureUnit.MINUTE)
                seconds < SECONDS_PER_DAY -> Measure(seconds / SECONDS_PER_HOUR, MeasureUnit.HOUR)
                else -> Measure(maxOf(days, 1L), MeasureUnit.DAY)
            }
            return MeasureFormat.getInstance(ulocale, MeasureFormat.FormatWidth.NARROW).format(measure)
        }
        val sameYear = dayOf(thenMillis, zone).year == dayOf(nowMillis, zone).year
        val format = DateFormat.getInstanceForSkeleton(if (sameYear) "MMMd" else "yyMMMd", ulocale)
        format.timeZone = android.icu.util.TimeZone.getTimeZone(TimeZone.getTimeZone(zone).id)
        return format.format(Date(thenMillis))
    }

    private fun dayOf(millis: Long, zone: ZoneId): LocalDate = LocalDate.ofInstant(Instant.ofEpochMilli(millis), zone)

    private const val MILLIS_PER_SECOND = 1000L
    private const val SECONDS_PER_MINUTE = 60L
    private const val SECONDS_PER_HOUR = 3600L
    private const val SECONDS_PER_DAY = 86_400L
    private const val RECENT_DAYS = 7L
}
