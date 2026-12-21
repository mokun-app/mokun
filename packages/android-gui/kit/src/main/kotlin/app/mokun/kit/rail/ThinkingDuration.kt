package app.mokun.kit.rail

import kotlin.math.max
import kotlin.math.roundToLong

/** "Thought for 1m 5s" as numbers: the client words it in the UI language. */
public data class ThoughtDuration(val minutes: Int?, val seconds: Int)

/** Elapsed run time as hours, minutes and seconds of the total. */
public data class ElapsedParts(val hours: Int, val minutes: Int, val seconds: Int, val totalSeconds: Int)

/** How long thinking and the steps behind a rail row took, from the steps' millisecond stamps. */
public object ThinkingDuration {
    public const val MIN_DISPLAYED_MS: Long = 500

    /** A running row shows its clock from here on; a step that settles sooner never flashes one. */
    public const val MIN_RUNNING_SECONDS: Int = 3

    public fun stepMs(step: RailStep, nowMs: Long): Long {
        if (step.kind != RailStep.Kind.THINKING) return 0
        val started = step.startedAt
        if (step.inFlight && step.completedAt == null) {
            return if (started == null) 0 else max(0L, (nowMs - started).toLong())
        }
        step.thinkingDurationMs?.let { return max(0L, it) }
        val completed = step.completedAt
        return if (started != null && completed != null) max(0L, (completed - started).toLong()) else 0
    }

    public fun totalMs(steps: List<RailStep>, nowMs: Long): Long = steps.sumOf { stepMs(it, nowMs) }

    public fun thought(ms: Long): ThoughtDuration {
        val seconds = max(1L, (ms / 1000.0).roundToLong()).toInt()
        return if (seconds < 60) ThoughtDuration(null, seconds) else ThoughtDuration(seconds / 60, seconds % 60)
    }

    /** Whole seconds the settled steps took together; null while one runs, a stamp is missing or it is quick. */
    public fun settledSeconds(steps: List<RailStep>): Int? {
        var totalMs = 0.0
        for (step in steps) {
            val started = step.startedAt
            val completed = step.completedAt
            if (step.inFlight || started == null || completed == null) return null
            totalMs += max(0.0, completed - started)
        }
        if (totalMs < MIN_DISPLAYED_MS) return null
        return max(1L, (totalMs / 1000).roundToLong()).toInt()
    }

    /** When the first step still in flight started (ms); null when none runs or it has no stamp. */
    public fun runningSince(steps: List<RailStep>): Double? = steps.firstOrNull { it.inFlight }?.startedAt

    /** True when the summary already names the thinking time, so a trailing elapsed would repeat it. */
    public fun summaryCarriesDuration(steps: List<RailStep>, nowMs: Long): Boolean =
        totalMs(steps, nowMs) >= MIN_DISPLAYED_MS

    /** How long a turn has worked, in ms; null before any step has started. */
    public fun turnElapsedMs(steps: List<RailStep>, nowMs: Long): Long? {
        val start = steps.mapNotNull { it.startedAt }.minOrNull() ?: return null
        val end = if (steps.any { it.inFlight }) {
            nowMs.toDouble()
        } else {
            steps.mapNotNull { it.completedAt ?: it.startedAt }.maxOrNull() ?: start
        }
        return max(0L, (end - start).toLong())
    }

    public fun elapsed(ms: Long): ElapsedParts {
        val total = max(1L, (ms / 1000.0).roundToLong()).toInt()
        return ElapsedParts(total / 3600, total % 3600 / 60, total % 60, total)
    }
}
