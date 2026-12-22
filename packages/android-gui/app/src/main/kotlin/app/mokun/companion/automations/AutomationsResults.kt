package app.mokun.companion.automations

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** Finished and running runs of every automation, with the filter on top; a run that has a chat opens it. */
internal fun LazyListScope.resultsSection(ui: AutomationsUi, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    sectionTitle("results-title") { stringResource(R.string.automations_results) }
    item(key = "results-filter") { FilterRow(ui.filter, model::setFilter) }
    if (ui.runs.isEmpty()) {
        when (ui.runsState) {
            LoadState.Failed -> item(key = "results-failed") { Message(stringResource(R.string.automations_results_failed), retry = model::retryRuns) }
            LoadState.Loaded -> item(key = "results-empty") { Message(stringResource(R.string.automations_results_empty), note = true) }
            LoadState.Loading -> Unit
        }
    }
    items(ui.runs, key = { "run-${it.id}" }) { row -> RunRowView(row, model.nowMillis()) { open(row.id, row.title) } }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FilterRow(selected: InboxFilter, onPick: (InboxFilter) -> Unit) {
    val colors = MokunTheme.colors
    val labels = listOf(
        InboxFilter.All to R.string.automations_filter_all,
        InboxFilter.Unread to R.string.automations_filter_unread,
        InboxFilter.Problems to R.string.automations_filter_problems,
    )
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(horizontal = Space.s24, vertical = Space.s8).testTag("ResultsFilter")) {
        labels.forEachIndexed { index, (filter, label) ->
            SegmentedButton(
                selected = filter == selected,
                onClick = { onPick(filter) },
                shape = SegmentedButtonDefaults.itemShape(index, labels.size),
                modifier = Modifier.heightIn(min = TouchTarget).testTag("Filter-${filter.wire}"),
                colors = SegmentedButtonDefaults.colors(
                    activeContainerColor = colors.chromeRaised, activeContentColor = colors.ink, activeBorderColor = colors.border,
                    inactiveContainerColor = colors.panelBackground, inactiveContentColor = colors.inkSecondary, inactiveBorderColor = colors.border,
                ),
                icon = {},
            ) { Text(stringResource(label), style = MokunText.chrome(TypeSize.label, if (filter == selected) FontWeight.SemiBold else FontWeight.Normal, colors.ink), maxLines = 1) }
        }
    }
}

/** A message with its way out: Retry after a failed read, the connection note under the first empty state. */
@Composable
internal fun Message(text: String, retry: (() -> Unit)? = null, note: Boolean = false) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().padding(horizontal = Space.s24, vertical = Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        Text(text, style = MokunText.chrome(TypeSize.label, color = colors.inkMuted))
        if (retry != null) MokunButton(stringResource(R.string.action_retry), retry, Modifier.testTag("Retry"), look = ButtonLook.Bordered)
        if (note) ConnectionNote()
    }
}

@Composable
internal fun ConnectionNote() {
    Text(
        stringResource(R.string.automations_connection_note, stringResource(R.string.host_noun_computer)),
        style = MokunText.chrome(TypeSize.badge, color = MokunTheme.colors.inkMuted),
    )
}

@Composable
private fun RunRowView(row: RunRow, now: Long, onOpen: () -> Unit) {
    val colors = MokunTheme.colors
    val locale = LocalConfiguration.current.locales[0]
    val whenText = RunAge.ago(row.atMillis, now, locale)
    val unread = stringResource(R.string.automations_unread)
    Row(
        Modifier.fillMaxWidth().heightIn(min = TouchTarget)
            .let { if (row.opensChat) it.clickable(role = Role.Button, onClick = onOpen) else it }
            .padding(horizontal = Space.s24, vertical = Space.s10)
            .semantics(mergeDescendants = true) { if (row.unread) stateDescription = unread }
            .testTag("Run-${row.id}"),
        horizontalArrangement = Arrangement.spacedBy(Space.s10),
        verticalAlignment = Alignment.Top,
    ) {
        Row(Modifier.padding(top = Space.s6).size(Space.s8).background(if (row.unread) colors.accent else androidx.compose.ui.graphics.Color.Transparent, CircleShape)) {}
        Column(Modifier.weight(1f)) {
            Text(row.title, style = MokunText.chrome(TypeSize.callout, if (row.unread) FontWeight.SemiBold else FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                runLineText(row.line, whenText),
                style = MokunText.chrome(TypeSize.caption, color = if (row.problem) colors.danger else colors.inkMuted),
                maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
