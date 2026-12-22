package app.mokun.companion.automations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import java.time.ZoneId

/** Every automation of the visible scopes: its switch, its next run in local time, and Run now. */
internal fun LazyListScope.agentsSection(ui: AutomationsUi, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    sectionTitle("agents-title") { stringResource(R.string.automations_agents_header) }
    if (ui.agents.isEmpty()) {
        when (ui.agentsState) {
            LoadState.Failed -> item(key = "agents-failed") { Message(stringResource(R.string.automations_agents_failed), retry = model::retryAgents) }
            LoadState.Loaded -> item(key = "agents-empty") { Message(stringResource(R.string.automations_agents_empty, stringResource(R.string.host_noun_computer))) }
            LoadState.Loading -> Unit
        }
    }
    items(ui.agents, key = { "agent-${it.agent.id}" }) { row -> AgentCard(row, busy = row.agent.id in ui.busy, model, open) }
    // The first empty state carries this note already.
    if (ui.runs.isNotEmpty() || ui.runsState == LoadState.Loading) item(key = "agents-note") { Column(Modifier.padding(horizontal = Space.s24, vertical = Space.s8)) { ConnectionNote() } }
}

@Composable
private fun AgentCard(row: AgentRow, busy: Boolean, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    val colors = MokunTheme.colors
    Column(
        Modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s6).cardLook().padding(Space.s16).testTag("Agent-${row.agent.name}"),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                Text(row.agent.title, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
                if (row.needsTrust) TrustNote(noun = stringResource(R.string.host_noun_computer)) else nextRunText(row)?.let {
                    Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
                }
            }
            if (row.canPause) ActiveSwitch(row, busy, model)
        }
        MokunButton(
            stringResource(R.string.automations_run_now), { model.runNow(row) { id, title -> open(id, title) } },
            Modifier.testTag("RunNow-${row.agent.name}"),
            look = ButtonLook.Bordered, enabled = !busy && !row.needsTrust,
        )
    }
}

@Composable
private fun TrustNote(noun: String) {
    val colors = MokunTheme.colors
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalAlignment = Alignment.CenterVertically) {
        MokunIcon(AppGlyphs.Lock, null, size = IconSize.caption, tint = colors.warning)
        Text(stringResource(R.string.automations_trust_title, noun), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, colors.warning))
    }
    Text(stringResource(R.string.automations_trust_note, noun), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
}

@Composable
private fun nextRunText(row: AgentRow): String? {
    val millis = row.nextRunMillis ?: return null
    val locale = LocalConfiguration.current.locales[0]
    return stringResource(R.string.automations_next_run, RunAge.nextRun(millis, locale, ZoneId.systemDefault()))
}

/** The switch says what it does: a paused automation reads as an off "Active". */
@Composable
private fun ActiveSwitch(row: AgentRow, busy: Boolean, model: AutomationsViewModel) {
    val colors = MokunTheme.colors
    val description = stringResource(R.string.automations_active_for, row.agent.title)
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
        Text(stringResource(R.string.automations_active), style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
        Switch(
            checked = !row.paused,
            onCheckedChange = { model.setPaused(row, !it) },
            enabled = !busy,
            modifier = Modifier.semantics { contentDescription = description }.testTag("Active-${row.agent.name}"),
            colors = SwitchDefaults.colors(
                checkedTrackColor = colors.accentFill, checkedThumbColor = colors.onAccent, uncheckedTrackColor = colors.chromeFill,
                uncheckedThumbColor = colors.inkMuted, uncheckedBorderColor = colors.border,
            ),
        )
    }
}
