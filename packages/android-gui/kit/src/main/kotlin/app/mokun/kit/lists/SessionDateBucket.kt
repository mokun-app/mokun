package app.mokun.kit.lists

import java.time.Instant
import java.time.ZoneId
import java.time.temporal.ChronoUnit

/** The chat list's date groups: pinned, then local calendar days of the last update. */
public enum class SessionDateBucket {
    PINNED,
    TODAY,
    YESTERDAY,
    PREVIOUS_WEEK,
    OLDER;

    public companion object {
        /** A future timestamp (clock skew) counts as today. */
        public fun of(pinned: Boolean, updatedMs: Long, nowMs: Long, zone: ZoneId): SessionDateBucket {
            if (pinned) return PINNED
            val days = ChronoUnit.DAYS.between(day(updatedMs, zone), day(nowMs, zone))
            return when {
                days < 1 -> TODAY
                days == 1L -> YESTERDAY
                days <= 7 -> PREVIOUS_WEEK
                else -> OLDER
            }
        }

        /** Non-empty groups in bucket order; each keeps the order of [items]. */
        public fun <T> groups(
            items: List<T>,
            nowMs: Long,
            zone: ZoneId,
            isPinned: (T) -> Boolean,
            updatedMs: (T) -> Long,
        ): List<Pair<SessionDateBucket, List<T>>> {
            val byBucket = items.groupBy { of(isPinned(it), updatedMs(it), nowMs, zone) }
            return entries.mapNotNull { bucket -> byBucket[bucket]?.let { bucket to it } }
        }

        internal fun day(ms: Long, zone: ZoneId) = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
    }
}

/** The quiet trailing age of a chat row, as a unit and number; the client words it in the UI language. */
public sealed interface ChatAge {
    public data object Now : ChatAge

    public data class Minutes(val value: Int) : ChatAge

    public data class Hours(val value: Int) : ChatAge

    public data class Days(val value: Int) : ChatAge

    /** A date, without a year when it is this year. */
    public data class Date(val epochMs: Long, val sameYear: Boolean) : ChatAge

    public companion object {
        private const val MAX_DAYS = 7
        private const val MINUTE = 60.0
        private const val HOUR = 3600.0
        private const val DAY = 86_400.0

        public fun of(updatedMs: Long, nowMs: Long, zone: ZoneId): ChatAge {
            val seconds = (nowMs - updatedMs) / 1000.0
            if (seconds < MINUTE) return Now
            val updated = SessionDateBucket.day(updatedMs, zone)
            val days = ChronoUnit.DAYS.between(updated, SessionDateBucket.day(nowMs, zone))
            if (days > MAX_DAYS) return Date(updatedMs, updated.year == SessionDateBucket.day(nowMs, zone).year)
            return when {
                seconds < HOUR -> Minutes((seconds / MINUTE).toInt())
                seconds < DAY -> Hours((seconds / HOUR).toInt())
                else -> Days(maxOf(days, 1L).toInt())
            }
        }
    }
}
