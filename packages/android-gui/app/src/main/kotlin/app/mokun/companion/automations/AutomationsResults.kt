package app.mokun.companion.automations

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.Choice
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.MokunButton
import app.mokun.design.components.SegmentedChoice
import app.mokun.design.components.groupItem
import app.mokun.design.components.groupItems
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
            LoadState.Failed -> groupItem("results-failed") { Message(stringResource(R.string.automations_results_failed), retry = model::retryRuns) }
            LoadState.Loaded -> groupItem("results-empty") { Message(stringResource(R.string.automations_results_empty), note = true) }
            LoadState.Loading -> Unit
        }
    }
    groupItems(ui.runs, key = { "run-${it.id}" }, dividerStart = RunTextInset) { row -> RunRowView(row, model.nowMillis()) { open(row.id, row.title) } }
}

/** Where a run's text starts inside its card, behind the unread dot; the dividers start there too. */
private val RunTextInset = Space.s16 + Space.s8 + Space.s10

@Composable
private fun FilterRow(selected: InboxFilter, onPick: (InboxFilter) -> Unit) {
    val choices = listOf(
        Choice(InboxFilter.All, stringResource(R.string.automations_filter_all)),
        Choice(InboxFilter.Unread, stringResource(R.string.automations_filter_unread)),
        Choice(InboxFilter.Problems, stringResource(R.string.automations_filter_problems)),
    )
    SegmentedChoice(choices, selected, onPick, Modifier.padding(horizontal = Space.s40, vertical = Space.s8).testTag("ResultsFilter"))
}

/** A message with its way out: Retry after a failed read, the connection note under the first empty state. */
@Composable
internal fun Message(text: String, retry: (() -> Unit)? = null, note: Boolean = false) {
    val colors = MokunTheme.colors
    Column(Modifier.fillMaxWidth().padding(Space.s16), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        Text(text, style = MokunText.chrome(TypeSize.label, color = colors.inkMuted))
        if (retry != null) MokunButton(stringResource(R.string.action_retry), retry, Modifier.testTag("Retry"), look = ButtonLook.Bordered)
        if (note) Text(connectionNote(), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
    }
}

@Composable
private fun connectionNote(): String = stringResource(R.string.automations_connection_note, hostNoun())

@Composable
internal fun ConnectionNote() = GroupFooter(connectionNote())

@Composable
private fun RunRowView(row: RunRow, now: Long, onOpen: () -> Unit) {
    val colors = MokunTheme.colors
    val locale = LocalConfiguration.current.locales[0]
    val whenText = RunAge.ago(row.atMillis, now, locale)
    val unread = stringResource(R.string.automations_unread)
    Row(
        Modifier.fillMaxWidth().heightIn(min = TouchTarget)
            .let { if (row.opensChat) it.clickable(role = Role.Button, onClick = onOpen) else it }
            .padding(horizontal = Space.s16, vertical = Space.s10)
            .semantics(mergeDescendants = true) { if (row.unread) stateDescription = unread }
            .testTag("Run-${row.id}"),
        horizontalArrangement = Arrangement.spacedBy(Space.s10),
        verticalAlignment = Alignment.Top,
    ) {
        Box(Modifier.padding(top = Space.s8).size(Space.s8).background(if (row.unread) colors.accent else Color.Transparent, CircleShape))
        Column(Modifier.weight(1f)) {
            Text(row.title, style = MokunText.chrome(TypeSize.body, if (row.unread) FontWeight.SemiBold else FontWeight.Normal), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                runLineText(row.line, whenText),
                style = MokunText.chrome(TypeSize.caption, color = if (row.problem) colors.danger else colors.inkMuted),
                maxLines = 2, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}
