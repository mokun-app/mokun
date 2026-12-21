package app.mokun.kit.run

import java.math.BigDecimal
import java.math.RoundingMode
import kotlin.math.min

/** Display rules of the session plan: effective status per item, counts, the active one. */
public data class TodoProgress(
    val statuses: List<String>,
    val completedCount: Int,
    val totalCount: Int,
    val activeIndex: Int?,
    val allDone: Boolean,
) {
    val progressLabel: String get() = "$completedCount/$totalCount"

    public companion object {
        /** [current]: per item, whether it belongs to the current submit; a missing entry reads as current. */
        public fun of(raw: List<String>, current: List<Boolean>? = null): TodoProgress {
            val effective = raw.mapIndexed { i, s -> if (s == "in_progress" && !(current?.getOrNull(i) ?: true)) "pending" else s }
            return TodoProgress(
                statuses = effective,
                completedCount = raw.count { it == "completed" },
                totalCount = raw.size,
                activeIndex = effective.indexOf("in_progress").takeIf { it >= 0 },
                allDone = raw.isNotEmpty() && raw.none(::isOpenWork),
            )
        }

        public fun isOpenWork(status: String): Boolean = status == "pending" || status == "in_progress"
    }
}

/** The context-window meter over the broadcast token counts; the level is the runtime's own scale. */
public data class ContextUsage(
    val usedTokens: Long,
    val limitTokens: Long,
    /** The limit is a guess: no server or catalog reported it. */
    val windowAssumed: Boolean,
    val level: Level,
) {
    public enum class Level { NORMAL, ELEVATED, CRITICAL }

    /** Clamped to 0..1 for gauges. */
    val fraction: Double get() = min(1.0, usedTokens.toDouble() / limitTokens.toDouble())

    /** Floored from the token counts: `fraction * 100` can land just under a whole percent (0.29 * 100). */
    val percent: Int get() = min(100.0, usedTokens * 100.0 / limitTokens).toInt()
    val compactLabel: String get() = "${compactTokens(usedTokens)} / ${compactTokens(limitTokens)}"

    public companion object {
        /** Null until the runtime knows the window. */
        public fun of(used: Long?, limit: Long?, windowSource: String? = null, usageLevel: String? = null): ContextUsage? {
            if (limit == null || limit <= 0) return null
            val level = when (usageLevel) {
                "critical" -> Level.CRITICAL
                "elevated" -> Level.ELEVATED
                else -> Level.NORMAL
            }
            return ContextUsage(maxOf(0L, used ?: 0L), limit, windowSource == "assumed", level)
        }

        /** 999_950 is where one decimal of thousands would round up to "1000.0k". */
        public fun compactTokens(n: Long): String = when {
            n >= 999_950 -> oneDecimal(n / 1_000_000.0) + "M"
            n >= 1_000 -> oneDecimal(n / 1_000.0) + "k"
            else -> n.toString()
        }

        /** One decimal as C's printf rounds: the exact binary value, ties to even. */
        private fun oneDecimal(value: Double): String = BigDecimal(value).setScale(1, RoundingMode.HALF_EVEN).toPlainString()
    }
}

/** The thinking levels a model offers. */
public data class ThinkingLevelCatalog(val controllable: Boolean, val levelIds: List<String>, val defaultLevelId: String)

public object ThinkingLevelClamp {
    /** Catalog ids a legacy alias stands for, best first. */
    private val aliases = mapOf("fast" to listOf("off", "none"), "deep" to listOf("max", "high", "on"))

    /** A stored level the model does not offer maps onto the model's own catalog. */
    public fun clamp(stored: String, catalog: ThinkingLevelCatalog): String {
        val fallback = catalog.defaultLevelId.ifEmpty { "auto" }
        if (!catalog.controllable) return fallback
        if (catalog.levelIds.isEmpty() || stored in catalog.levelIds) return stored
        return aliases[stored]?.firstOrNull { it in catalog.levelIds } ?: fallback
    }
}
