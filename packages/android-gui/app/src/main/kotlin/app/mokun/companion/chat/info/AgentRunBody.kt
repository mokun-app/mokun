package app.mokun.companion.chat.info

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.agents.AgentCup
import app.mokun.companion.chat.markdown.MarkdownEnv
import app.mokun.companion.chat.markdown.MarkdownView
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/** What one sub-agent was asked, reported and did; the sheet of steps and the chat info both show it. */
@Composable
internal fun AgentRunBody(run: SubAgentRun, env: MarkdownEnv, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val now = rememberNow(run.isRunning)
    var stepsOpen by remember(run.callId) { mutableStateOf(run.isRunning) }
    var taskOpen by remember(run.callId) { mutableStateOf(false) }
    var reportOpen by remember(run.callId) { mutableStateOf(true) }
    Column(modifier, verticalArrangement = Arrangement.spacedBy(Space.s16)) {
        Column(verticalArrangement = Arrangement.spacedBy(Space.s4)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.CenterVertically) {
                AgentCup(run.icon, side = IconSize.display)
                Text(run.name, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
            }
            run.title?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary)) }
            StatusLine(run, now)
        }
        run.brief?.let { Fold(stringResource(R.string.info_task), taskOpen, { taskOpen = !taskOpen }, previews = true) { Text(it, style = MokunText.chrome(TypeSize.label), maxLines = if (taskOpen) Int.MAX_VALUE else TASK_PREVIEW_LINES, overflow = TextOverflow.Ellipsis) } }
        run.report?.let { Fold(stringResource(R.string.info_report), reportOpen, { reportOpen = !reportOpen }) { MarkdownView(it, env, size = TypeSize.label) } }
        if (run.steps.isNotEmpty() || run.omittedSteps > 0) {
            Fold(stringResource(R.string.info_steps), stepsOpen, { stepsOpen = !stepsOpen }) {
                Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
                    if (run.omittedSteps > 0) Text(pluralStringResource(R.plurals.info_steps_omitted, run.omittedSteps, run.omittedSteps), style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
                    run.steps.forEach { StepRow(it) }
                }
            }
        }
        usageLine(run)?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted)) }
    }
}

private const val TASK_PREVIEW_LINES = 3

@Composable
private fun usageLine(run: SubAgentRun): String? {
    val locale = LocalConfiguration.current.locales[0]
    val tokens = (run.promptTokens ?: 0L) + (run.completionTokens ?: 0L)
    val parts = listOfNotNull(
        run.turns?.takeIf { it > 0 }?.let { stringResource(R.string.info_turns, it) },
        tokens.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.info_tokens, it.coerceAtMost(Int.MAX_VALUE.toLong()).toInt(), it) },
        run.costUsd?.takeIf { it > 0 }?.let { String.format(locale, "$%.2f", it) },
    )
    return parts.takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

@Composable
private fun Fold(title: String, open: Boolean, onToggle: () -> Unit, previews: Boolean = false, body: @Composable () -> Unit) {
    val colors = MokunTheme.colors
    val state = stringResource(if (open) R.string.info_expanded else R.string.info_collapsed)
    Column(verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        Row(
            Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onToggle).semantics { stateDescription = state }.padding(vertical = Space.s4),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.s6),
        ) {
            Text(title, style = MokunText.chrome(TypeSize.label, FontWeight.SemiBold, colors.inkMuted))
            MokunIcon(if (open) AppGlyphs.CaretDown else AppGlyphs.CaretRight, null, size = IconSize.caption, tint = colors.inkMuted)
        }
        if (open || previews) body()
    }
}

@Composable
private fun StepRow(step: SubAgentStep) {
    val colors = MokunTheme.colors
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) { }, horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.Top) {
        Column(Modifier.weight(1f)) {
            Text(step.title, style = MokunText.chrome(TypeSize.label, color = if (step.phase == "failed") colors.danger else colors.ink), maxLines = 2, overflow = TextOverflow.Ellipsis)
            step.subtitle?.takeIf { it.isNotBlank() }?.let { Text(it, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted), maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
        when (step.phase) {
            "failed" -> MokunIcon(AppGlyphs.Close, stringResource(R.string.info_failed), size = IconSize.caption, tint = colors.danger)
            "running" -> MokunIcon(AppGlyphs.Clock, stringResource(R.string.info_running), size = IconSize.caption, tint = colors.inkMuted)
            else -> MokunIcon(AppGlyphs.Check, null, size = IconSize.caption, tint = colors.inkMuted)
        }
    }
}
