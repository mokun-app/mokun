package app.mokun.companion.automations

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun

/** Stands in where the computer named a cause without words. */
@Composable
private fun unwordedText(): String = stringResource(R.string.automations_problem_generic)

/** What a refused or unanswered call says. */
@Composable
fun failureText(failure: AgentFailure): String = when (failure) {
    AgentFailure.NoAnswer -> stringResource(R.string.automations_no_answer, hostNoun())
    AgentFailure.Stale -> stringResource(R.string.automations_stale)
    AgentFailure.Unworded -> unwordedText()
    is AgentFailure.Said -> failure.text
}

/** The second line of a result row: its state and when. */
@Composable
fun runLineText(line: RunLine, whenText: String): String = when (line) {
    RunLine.Running -> "${stringResource(R.string.automations_status_running)} · $whenText"
    RunLine.Waiting -> "${stringResource(R.string.automations_waiting_header)} · $whenText"
    is RunLine.Problem -> {
        val why = when (val why = line.why) {
            RunWhy.Unsaid -> stringResource(R.string.automations_status_failed)
            RunWhy.Unworded -> unwordedText()
            is RunWhy.Text -> why.text
        }
        val skipped = line.skipped?.let { stringResource(R.string.automations_skipped, it) }
        "${listOfNotNull(why, skipped).joinToString(" ")} · $whenText"
    }
    is RunLine.Skipped -> "${stringResource(R.string.automations_skipped, line.count)} · $whenText"
    RunLine.Quiet -> whenText
}
