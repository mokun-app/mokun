package app.mokun.companion.chat.rail

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.kit.rail.ThinkingDuration

/** Words for the rail's numbers: built from string resources and typed fields, never from other text. */
internal object RailText {
    private const val MS = 1000L

    @Composable
    fun duration(ms: Long): String {
        val parts = ThinkingDuration.elapsed(ms)
        return when {
            parts.hours > 0 -> stringResource(R.string.tr_duration_hm, parts.hours, parts.minutes)
            parts.minutes > 0 -> stringResource(R.string.tr_duration_ms, parts.minutes, parts.seconds)
            else -> stringResource(R.string.tr_duration_s, parts.seconds)
        }
    }

    @Composable
    fun steps(count: Int): String = pluralStringResource(R.plurals.tr_steps_count, count, count)

    @Composable
    fun failed(count: Int): String = pluralStringResource(R.plurals.tr_failed_count, count, count)

    /** The finished line: "Worked 1m 12s · 12 steps", "12 steps", "Thought for 4s", "Thought briefly". */
    @Composable
    fun headline(headline: ActivityHeadline, failedRows: Int): String {
        val base = when (headline) {
            is ActivityHeadline.Worked -> stringResource(R.string.tr_activity_worked, duration(headline.elapsedMs), steps(headline.steps))
            is ActivityHeadline.StepsOnly -> steps(headline.steps)
            is ActivityHeadline.ThoughtFor -> stringResource(R.string.tr_thought_for, duration(headline.ms))
            ActivityHeadline.ThoughtBriefly -> stringResource(R.string.tr_thought_briefly)
        }
        return if (failedRows > 0) "$base · ${failed(failedRows)}" else base
    }

    @Composable
    fun andMore(list: String, more: Int): String = stringResource(R.string.tr_targets_and_more, list, more)
}
