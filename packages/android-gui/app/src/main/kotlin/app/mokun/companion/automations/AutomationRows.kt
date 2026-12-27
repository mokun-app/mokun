package app.mokun.companion.automations

import app.mokun.kit.agents.AgentSkips
import java.time.OffsetDateTime

/** Why a run did not go well, as far as the computer said. */
sealed interface RunWhy {
    /** Nothing said: a plain "Failed". */
    data object Unsaid : RunWhy

    /** A cause an older computer named only in codes: the generic sentence stands for it. */
    data object Unworded : RunWhy

    data class Text(val text: String) : RunWhy
}

/** What a result row says besides its title. */
sealed interface RunLine {
    data object Running : RunLine

    data object Waiting : RunLine

    data class Problem(val why: RunWhy, val skipped: Int?) : RunLine

    data class Skipped(val count: Int) : RunLine

    data object Quiet : RunLine
}

/** One run of the results inbox, ready to draw. */
data class RunRow(
    val id: String,
    val title: String,
    val unread: Boolean,
    val problem: Boolean,
    val opensChat: Boolean,
    val line: RunLine,
    val atMillis: Long,
)

/** One automation of the roster, ready to draw. */
data class AgentRow(
    val agent: AgentSummary,
    val paused: Boolean,
    val needsTrust: Boolean,
    /** Null while paused, without a schedule or when the computer's time does not read. */
    val nextRunMillis: Long?,
    /** A read-only import has no switch of its own. */
    val canPause: Boolean,
    /** The runtime's status of the row; null from an older computer. */
    val status: RowStatus? = null,
)

/** The runtime's label of a roster row, with the key that picks its glyph and tint. */
data class RowStatus(val key: String, val label: String) {
    enum class Tone { Attention, Danger, Neutral }

    val tone: Tone
        get() = when (key) {
            "waiting", "needs_trust", "needs_fix" -> Tone.Attention
            "failed" -> Tone.Danger
            else -> Tone.Neutral
        }

    companion object {
        fun of(agent: AgentSummary): RowStatus? {
            val key = agent.status ?: return null
            val label = agent.statusLabel?.takeIf { it.isNotEmpty() } ?: return null
            return RowStatus(key, label)
        }
    }
}

object AutomationRows {
    fun run(run: InboxRun): RunRow {
        val skipped = AgentSkips.repeated(run.skipCount)
        val line = when {
            run.status == "running" -> RunLine.Running
            run.status == "waiting" -> RunLine.Waiting
            run.problem -> RunLine.Problem(why(run), skipped)
            run.status == "skipped" && skipped != null -> RunLine.Skipped(skipped)
            else -> RunLine.Quiet
        }
        return RunRow(run.sessionId, run.title.ifEmpty { run.agent }, run.unread, run.problem, run.hasChat, line, (run.endedAt ?: run.startedAt).toLong())
    }

    private fun why(run: InboxRun): RunWhy = when {
        run.reasonText != null -> RunWhy.Text(run.reasonText)
        run.unworded -> RunWhy.Unworded
        else -> RunWhy.Unsaid
    }

    fun agent(agent: AgentSummary, status: AgentsStatus): AgentRow {
        val entry = status.entryFor(agent)
        val paused = entry?.paused ?: agent.paused
        return AgentRow(
            agent, paused, TrustState.needsConsent(agent.trust) || entry?.needsTrust == true,
            if (paused) null else instantOf(entry?.nextRunAt ?: agent.nextRunAt), agent.writeScope != null, RowStatus.of(agent),
        )
    }

    /** The computer writes ISO 8601 with or without fractions and with `Z` or an offset. */
    fun instantOf(iso: String?): Long? = iso?.let { runCatching { OffsetDateTime.parse(it).toInstant().toEpochMilli() }.getOrNull() }
}
