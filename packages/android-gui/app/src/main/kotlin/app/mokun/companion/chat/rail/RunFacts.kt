package app.mokun.companion.chat.rail

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.kit.rail.RailRunLabels

/** The counted facts of a run round, by the kit's keys. */
internal object RailRunLabelsFacts {
    fun of(round: DisplayRound): List<Pair<String, Int>> =
        RailRunLabels.roundFacts(round.round.edits, round.round.lookups).map { it.key to it.count }
}

/** Words for a run fact; the key is the kit's, the language the UI's. */
internal object RunFactText {
    @Composable
    fun of(key: String, count: Int): String = when (key) {
        RailRunLabels.EDITS -> pluralStringResource(R.plurals.tr_run_edits, count, count)
        RailRunLabels.SEARCHES -> pluralStringResource(R.plurals.tr_run_searches, count, count)
        RailRunLabels.CHECKED_IN_BROWSER -> stringResource(R.string.tr_checked_in_browser)
        else -> stringResource(R.string.tr_checked)
    }
}
