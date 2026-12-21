package app.mokun.companion.chat.rail

import app.mokun.client.wire.PresentationKind
import app.mokun.client.wire.TurnStepSnapshot
import app.mokun.kit.rail.ThinkingDuration
import app.mokun.kit.rail.TurnGroup

/** What a finished turn's one line says, as numbers; the composable words it in the UI language. */
internal sealed interface ActivityHeadline {
    /** "Worked 1m 12s · 12 steps". */
    data class Worked(val elapsedMs: Long, val steps: Int) : ActivityHeadline

    /** "12 steps": a turn too quick to name its time. */
    data class StepsOnly(val steps: Int) : ActivityHeadline

    /** A turn of thoughts only: "Thought for 4s". */
    data class ThoughtFor(val ms: Long) : ActivityHeadline

    data object ThoughtBriefly : ActivityHeadline
}

/**
 * A turn's work in one line: how long it ran, how many rows its steps make on the activity sheet and how
 * many of those stayed failed. The transcript shows this line; the steps open in the sheet.
 */
internal data class TurnActivitySummary(
    val elapsedMs: Long?,
    /** Tool, agent and run rows the sheet shows: repeats merged, a retried failure riding on its retry. */
    val toolRows: Int,
    val failedRows: Int,
    val thoughtMs: Long,
    /** The step of the last row that stayed failed; its reason reads under a finished turn's line. */
    val lastFailure: TurnStepSnapshot?,
) {
    val headline: ActivityHeadline
        get() = when {
            toolRows == 0 ->
                if (thoughtMs >= ThinkingDuration.MIN_DISPLAYED_MS) ActivityHeadline.ThoughtFor(thoughtMs) else ActivityHeadline.ThoughtBriefly
            elapsedMs != null && elapsedMs >= MIN_ELAPSED_MS -> ActivityHeadline.Worked(elapsedMs, toolRows)
            else -> ActivityHeadline.StepsOnly(toolRows)
        }

    companion object {
        /** A turn shorter than a second names no time. @provenance contract */
        const val MIN_ELAPSED_MS = 1000L

        /** Null for a turn with neither tools nor thoughts: it has no activity to open. */
        fun of(steps: List<TurnStepSnapshot>, groups: List<TurnGroup>, nowMs: Long): TurnActivitySummary? {
            val thoughts = steps.filter { it.kind == PresentationKind.Thinking }
            if (thoughts.isEmpty() && steps.none { it.kind == PresentationKind.Tool }) return null
            val rows = activityRows(steps, groups)
            val failed = rows.filter { it.chip.failed }
            return TurnActivitySummary(
                elapsedMs = ThinkingDuration.turnElapsedMs(steps.toRailSteps(), nowMs),
                toolRows = rows.size,
                failedRows = failed.size,
                thoughtMs = ThinkingDuration.totalMs(thoughts.toRailSteps(), nowMs),
                lastFailure = failed.lastOrNull()?.steps?.lastOrNull(),
            )
        }
    }
}
