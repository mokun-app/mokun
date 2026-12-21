package app.mokun.kit.contracts

/**
 * Which welcome-greeting lines speak a coder's language. Pools and their line texts are the client's
 * resources (string keys `welcome_greetings_<pool>_g<n>`, n from 1); only the Code surface draws
 * the lines listed here.
 */
public object WelcomeGreetings {
    public enum class Surface { CHAT, CODE }

    public enum class Pool(public val key: String, public val codeOnly: Set<Int>) {
        EARLY_MORNING("earlyMorning", setOf(1, 3, 9, 10)),
        MORNING("morning", setOf(1, 4, 5, 7)),
        MIDDAY("midday", setOf(2, 3, 6)),
        AFTERNOON("afternoon", setOf(3, 4, 8, 9)),
        EVENING("evening", setOf(2, 4, 5, 8, 9, 10)),
        LATE_NIGHT("lateNight", setOf(1, 2, 4, 7, 8, 9)),
        DEEP_NIGHT("deepNight", setOf(2, 3, 4, 5, 6)),
        MONDAY("monday", setOf(6)),
        FRIDAY("friday", setOf(1, 2, 3, 5)),
        SATURDAY("saturday", setOf(1, 4, 6, 7, 8)),
        SUNDAY("sunday", setOf(4, 7)),
    }

    /** One line of a pool: its pool and 1-based position, the client looks the text up by them. */
    public data class Line(val pool: Pool, val number: Int) {
        val resourceKey: String get() = "welcome_greetings_${pool.key}_g$number"
    }

    /**
     * The pools a draw may take at this weekday (`java.util.Calendar` numbering, 1 = Sunday) and hour:
     * the day's own pool, if it has one, then the hour's.
     */
    public fun pools(weekday: Int, hour: Int): List<Pool> = listOfNotNull(dayPool(weekday), timeOfDay(hour))

    /** Lines of `poolLineCounts` a draw may take; chat and start pages stay neutral, only code draws coder lines. */
    public fun candidates(
        weekday: Int,
        hour: Int,
        poolLineCounts: Map<Pool, Int>,
        surface: Surface? = null,
    ): List<Line> {
        val drawsCodeLines = surface == Surface.CODE
        return pools(weekday, hour).flatMap { pool ->
            (1..(poolLineCounts[pool] ?: 0)).mapNotNull { number ->
                if (!drawsCodeLines && number in pool.codeOnly) null else Line(pool, number)
            }
        }
    }

    internal fun dayPool(weekday: Int): Pool? = when (weekday) {
        1 -> Pool.SUNDAY
        2 -> Pool.MONDAY
        6 -> Pool.FRIDAY
        7 -> Pool.SATURDAY
        else -> null
    }

    internal fun timeOfDay(hour: Int): Pool = when (hour) {
        in 5..8 -> Pool.EARLY_MORNING
        in 9..11 -> Pool.MORNING
        in 12..14 -> Pool.MIDDAY
        in 15..17 -> Pool.AFTERNOON
        in 18..20 -> Pool.EVENING
        in 21..23 -> Pool.LATE_NIGHT
        else -> Pool.DEEP_NIGHT
    }
}
