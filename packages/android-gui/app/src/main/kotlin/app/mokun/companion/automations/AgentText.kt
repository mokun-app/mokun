package app.mokun.companion.automations

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.kit.agents.AgentProblemCodes

/** The phone's words for the computer's language-free problem codes; a code it does not know reads as a generic sentence, never as the code. */
@Composable
fun problemSentence(code: String): String {
    val noun = stringResource(R.string.host_noun_computer)
    return when (code) {
        "needs_trust" -> stringResource(R.string.automations_problem_needs_trust, noun)
        "model_no_endpoint", "model_unreachable" -> stringResource(R.string.automations_problem_model)
        "mcp_not_connected", "mcp_disconnected" -> stringResource(R.string.automations_problem_mcp)
        "script_not_granted" -> stringResource(R.string.automations_problem_script, noun)
        "folder_missing", "folder_unreadable" -> stringResource(R.string.automations_problem_folder)
        "agent_busy" -> stringResource(R.string.automations_problem_busy)
        "queue_removed" -> stringResource(R.string.automations_problem_queue)
        "missed" -> stringResource(R.string.automations_problem_missed, noun)
        else -> stringResource(R.string.automations_problem_generic)
    }
}

/** What a refused or unanswered call says. */
@Composable
fun failureText(failure: AgentFailure): String = when (failure) {
    AgentFailure.NoAnswer -> stringResource(R.string.automations_no_answer, stringResource(R.string.host_noun_computer))
    AgentFailure.Stale -> stringResource(R.string.automations_stale)
    is AgentFailure.Problems -> failure.codes.map { problemSentence(it) }.joinToString(" ")
    is AgentFailure.Cause -> when (val reading = failure.reading) {
        is AgentProblemCodes.Reading.Codes -> reading.codes.map { problemSentence(it) }.joinToString(" ")
        is AgentProblemCodes.Reading.Unknown -> problemSentence(reading.code)
        is AgentProblemCodes.Reading.Plain -> reading.text
    }
}

/** The second line of a result row: its state and when. */
@Composable
fun runLineText(line: RunLine, whenText: String): String = when (line) {
    RunLine.Running -> "${stringResource(R.string.automations_status_running)} · $whenText"
    RunLine.Waiting -> "${stringResource(R.string.automations_waiting_header)} · $whenText"
    is RunLine.Problem -> {
        val why = when (val why = line.why) {
            RunWhy.Unsaid -> stringResource(R.string.automations_status_failed)
            is RunWhy.Codes -> why.codes.map { problemSentence(it) }.joinToString(" ")
            is RunWhy.Text -> why.text
        }
        val skipped = line.skipped?.let { stringResource(R.string.automations_skipped, it) }
        "${listOfNotNull(why, skipped).joinToString(" ")} · $whenText"
    }
    is RunLine.Skipped -> "${stringResource(R.string.automations_skipped, line.count)} · $whenText"
    RunLine.Quiet -> whenText
}
