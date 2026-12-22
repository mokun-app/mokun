package app.mokun.companion.automations

import app.mokun.kit.agents.AgentProblemCodes
import java.time.OffsetDateTime

/** Why a run did not go well, as far as the computer said. */
sealed interface RunWhy {
    /** Nothing said: a plain "Failed". */
    data object Unsaid : RunWhy

    data class Codes(val codes: List<String>) : RunWhy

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
)

object AutomationRows {
    fun run(run: InboxRun): RunRow {
        val skipped = AgentProblemCodes.skipCount(run.skipCount)
        val line = when {
            run.status == "running" -> RunLine.Running
            run.status == "waiting" -> RunLine.Waiting
            run.problem -> RunLine.Problem(why(run), skipped)
            run.status == "skipped" && skipped != null -> RunLine.Skipped(skipped)
            else -> RunLine.Quiet
        }
        return RunRow(run.sessionId, run.title.ifEmpty { run.agent }, run.unread, run.problem, run.hasChat, line, (run.endedAt ?: run.startedAt).toLong())
    }

    private fun why(run: InboxRun): RunWhy {
        val codes = run.reasonCodes.filter { it in AgentProblemCodes.known }
        if (codes.isNotEmpty()) return RunWhy.Codes(codes)
        val text = run.reason?.trim()?.takeIf { it.isNotEmpty() } ?: return RunWhy.Unsaid
        return when (val reading = AgentProblemCodes.read(text)) {
            is AgentProblemCodes.Reading.Codes -> RunWhy.Codes(reading.codes)
            is AgentProblemCodes.Reading.Unknown -> RunWhy.Codes(listOf(reading.code))
            is AgentProblemCodes.Reading.Plain -> RunWhy.Text(reading.text)
        }
    }

    fun agent(agent: AgentSummary, status: AgentsStatus): AgentRow {
        val entry = status.entryFor(agent)
        val paused = entry?.paused ?: agent.paused
        return AgentRow(
            agent, paused, TrustState.needsConsent(agent.trust) || entry?.needsTrust == true,
            if (paused) null else instantOf(entry?.nextRunAt ?: agent.nextRunAt), agent.writeScope != null,
        )
    }

    /** The computer writes ISO 8601 with or without fractions and with `Z` or an offset. */
    fun instantOf(iso: String?): Long? = iso?.let { runCatching { OffsetDateTime.parse(it).toInstant().toEpochMilli() }.getOrNull() }
}
