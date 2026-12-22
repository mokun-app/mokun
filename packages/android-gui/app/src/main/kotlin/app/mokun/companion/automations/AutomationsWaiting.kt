package app.mokun.companion.automations

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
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

/** Runs that wait for an answer: the question, and the one-time answer or the end of the run. */
internal fun LazyListScope.waitingSection(ui: AutomationsUi, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    if (ui.waiting.isEmpty()) return
    sectionTitle("waiting-title") { stringResource(R.string.automations_waiting_header) }
    items(ui.waiting, key = { "waiting-${it.sessionId}" }) { item ->
        WaitingCard(item, busy = item.sessionId in ui.busy, model, open)
    }
    item(key = "waiting-footer") {
        Text(
            stringResource(R.string.automations_waiting_footer),
            Modifier.padding(horizontal = Space.s24, vertical = Space.s8),
            style = MokunText.chrome(TypeSize.badge, color = MokunTheme.colors.inkMuted),
        )
    }
}

@Composable
private fun WaitingCard(item: AgentWaiting, busy: Boolean, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    val colors = MokunTheme.colors
    Column(
        Modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s6).cardLook().padding(Space.s16).testTag("Waiting-${item.sessionId}"),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Column(Modifier.fillMaxWidth().heightIn(min = TouchTarget).clickable(role = Role.Button) { open(item.sessionId, item.title) }) {
            Text(item.title, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
            item.askLabel?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary)) }
            item.reason?.takeIf { it.isNotEmpty() }?.let {
                Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
        val dryRun = item.dryRun
        if (dryRun != null) DryRunAnswers(item, dryRun, busy, model) else OnceOrEnd(item, busy, model)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OnceOrEnd(item: AgentWaiting, busy: Boolean, model: AutomationsViewModel) {
    val colors = MokunTheme.colors
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        MokunButton(
            stringResource(R.string.automations_allow_once), { model.answer(item, WaitingChoice.Once) },
            Modifier.describe(stringResource(R.string.automations_allow_once_for, item.title)).testTag("AllowOnce"), enabled = !busy,
        )
        MokunButton(
            stringResource(R.string.automations_end_run), { model.askToEnd(item) },
            Modifier.describe(stringResource(R.string.automations_end_run_for, item.title)).testTag("EndRun"), look = ButtonLook.Destructive, enabled = !busy,
        )
    }
    Text(
        stringResource(R.string.automations_allow_note, stringResource(R.string.host_noun_computer)),
        style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted),
    )
}

/** A dry run's question about a tool of a connected app: two answers, nothing to remember. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun DryRunAnswers(item: AgentWaiting, dryRun: DryRunAsk, busy: Boolean, model: AutomationsViewModel) {
    val colors = MokunTheme.colors
    dryRun.hint?.let { hint ->
        val text = if (hint == DryRunHint.Reads) R.string.automations_dry_reads else R.string.automations_dry_destructive
        Text(stringResource(text), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        MokunButton(
            stringResource(R.string.automations_dry_run), { model.answer(item, WaitingChoice.Once) },
            Modifier.describe(stringResource(R.string.automations_dry_run_for, item.title)).testTag("RunForReal"), look = ButtonLook.Bordered, enabled = !busy,
        )
        MokunButton(
            stringResource(R.string.automations_dry_skip), { model.answer(item, WaitingChoice.Skip) },
            Modifier.describe(stringResource(R.string.automations_dry_skip_for, item.title)).testTag("SkipCall"), look = ButtonLook.Bordered, enabled = !busy,
        )
    }
    Text(stringResource(R.string.automations_dry_note), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
}

private fun Modifier.describe(text: String): Modifier = semantics { contentDescription = text }
