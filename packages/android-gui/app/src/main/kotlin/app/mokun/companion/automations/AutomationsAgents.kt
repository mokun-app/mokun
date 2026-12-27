package app.mokun.companion.automations

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunSwitch
import app.mokun.design.components.groupItem
import app.mokun.design.components.groupItems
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
            LoadState.Failed -> groupItem("agents-failed") { Message(stringResource(R.string.automations_agents_failed), retry = model::retryAgents) }
            LoadState.Loaded -> groupItem("agents-empty") { Message(stringResource(R.string.automations_agents_empty, hostNoun())) }
            LoadState.Loading -> Unit
        }
    }
    groupItems(ui.agents, key = { "agent-${it.agent.id}" }, dividerStart = Space.s16) { row -> AgentCard(row, busy = row.agent.id in ui.busy, model, open) }
    // The first empty state carries this note already.
    if (ui.runs.isNotEmpty() || ui.runsState == LoadState.Loading) item(key = "agents-note") { ConnectionNote() }
}

@Composable
private fun AgentCard(row: AgentRow, busy: Boolean, model: AutomationsViewModel, open: (String, String?) -> Unit) {
    val colors = MokunTheme.colors
    Column(
        Modifier.fillMaxWidth().padding(Space.s16).testTag("Agent-${row.agent.name}"),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
                Text(row.agent.title, style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
                val noun = hostNoun()
                if (row.status != null) StatusLine(row.status) else if (row.needsTrust) TrustTitle(noun)
                if (row.needsTrust) {
                    Text(stringResource(R.string.automations_trust_note, noun), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
                } else {
                    nextRunText(row)?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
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
private fun TrustTitle(noun: String) =
    FactLine(AppGlyphs.Lock, stringResource(R.string.automations_trust_title, noun), MokunTheme.colors.warning)

/** The runtime's label with the glyph and tint of its status key. */
@Composable
private fun StatusLine(status: RowStatus) {
    val colors = MokunTheme.colors
    val glyph = when (status.key) {
        "waiting" -> ComposerGlyphs.HandPalm
        "needs_trust" -> AppGlyphs.Lock
        "failed", "needs_fix" -> AppGlyphs.Warning
        "paused" -> AppGlyphs.PauseCircle
        "running" -> AppGlyphs.Play
        "completed" -> AppGlyphs.DoneCircle
        "cancelled" -> AppGlyphs.StopCircle
        "idle" -> AppGlyphs.CircleDashed
        else -> AppGlyphs.Question
    }
    val tint = when (status.tone) {
        RowStatus.Tone.Attention -> colors.warning
        RowStatus.Tone.Danger -> colors.danger
        RowStatus.Tone.Neutral -> colors.inkMuted
    }
    FactLine(glyph, status.label, tint)
}

@Composable
private fun FactLine(glyph: Int, text: String, tint: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(Space.s4), verticalAlignment = Alignment.CenterVertically) {
        MokunIcon(glyph, null, size = IconSize.caption, tint = tint)
        Text(text, style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, tint))
    }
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
        MokunSwitch(
            on = !row.paused, enabled = !busy, onChange = { model.setPaused(row, !it) },
            modifier = Modifier.semantics { contentDescription = description }.testTag("Active-${row.agent.name}"),
        )
    }
}
