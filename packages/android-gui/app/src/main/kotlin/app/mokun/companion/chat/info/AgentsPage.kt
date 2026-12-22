package app.mokun.companion.chat.info

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.agents.AgentCup
import app.mokun.design.components.EmptyState
import app.mokun.design.components.groupItems
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.delay

/** The sub-agents this chat started, running ones first; a row opens that run. */
@Composable
internal fun AgentsPage(agents: List<SubAgentRun>, open: SubAgentRun?, onOpen: (String?) -> Unit) {
    when {
        open != null -> AgentDetail(open, onBack = { onOpen(null) })
        agents.isEmpty() -> EmptyState(stringResource(R.string.info_agents_empty), AppGlyphs.Robot, Modifier.fillMaxSize())
        else -> {
            val now = rememberNow(agents.any { it.isRunning })
            LazyColumn(Modifier.fillMaxSize().testTag("InfoAgents"), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = Space.s8)) {
                groupItems(agents, key = { it.callId }) { AgentRow(it, now) { onOpen(it.callId) } }
            }
        }
    }
}

/** A clock that ticks each second while [ticking]; a finished run's time needs no clock. */
@Composable
private fun rememberNow(ticking: Boolean): Long {
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(ticking) {
        while (ticking) {
            now = System.currentTimeMillis()
            delay(TICK_MS)
        }
    }
    return now
}

private const val TICK_MS = 1000L

@Composable
private fun AgentRow(run: SubAgentRun, now: Long, onClick: () -> Unit) {
    val colors = MokunTheme.colors
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).padding(horizontal = Space.s20, vertical = Space.s12),
        horizontalArrangement = Arrangement.spacedBy(Space.s12),
        verticalAlignment = Alignment.Top,
    ) {
        AgentCup(run.icon, side = IconSize.display)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(run.name, style = MokunText.chrome(TypeSize.body, FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            run.title?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary), maxLines = 2, overflow = TextOverflow.Ellipsis) }
            StatusLine(run, now)
        }
        MokunIcon(AppGlyphs.CaretRight, null, size = IconSize.toolbar, tint = colors.inkMuted)
    }
}

/** Running: the current activity and a ticking time; done: how long it took; failed and stopped say so. */
@Composable
internal fun StatusLine(run: SubAgentRun, now: Long) {
    val colors = MokunTheme.colors
    val elapsed = run.startedAtMs?.let { start -> InfoFormat.duration((run.endedAtMs ?: now) - start) }
    val text = when (run.state) {
        RunState.Running -> listOfNotNull(run.activity ?: stringResource(R.string.info_running), elapsed).joinToString(" · ")
        RunState.Completed -> elapsed?.let { stringResource(R.string.info_done_in, it) } ?: stringResource(R.string.info_done)
        RunState.Failed -> stringResource(R.string.info_failed)
        RunState.Interrupted -> stringResource(R.string.info_stopped)
    }
    Text(text, Modifier.semantics { if (run.isRunning) stateDescription = text }, style = MokunText.chrome(TypeSize.caption, color = if (run.state == RunState.Failed) colors.danger else colors.inkMuted), maxLines = 1, overflow = TextOverflow.Ellipsis)
}

@Composable
private fun AgentDetail(run: SubAgentRun, onBack: () -> Unit) {
    val colors = MokunTheme.colors
    val now = rememberNow(run.isRunning)
    var stepsOpen by remember(run.callId) { mutableStateOf(run.isRunning) }
    var taskOpen by remember(run.callId) { mutableStateOf(false) }
    var reportOpen by remember(run.callId) { mutableStateOf(true) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Space.s20, vertical = Space.s12).testTag("InfoAgentDetail"), verticalArrangement = Arrangement.spacedBy(Space.s16)) {
        Row(Modifier.clickable(role = Role.Button, onClick = onBack).padding(vertical = Space.s4), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
            MokunIcon(AppGlyphs.CaretLeft, null, size = IconSize.toolbar, tint = colors.inkSecondary)
            Text(stringResource(R.string.info_agents), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        }
        Column(verticalArrangement = Arrangement.spacedBy(Space.s4)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s10), verticalAlignment = Alignment.CenterVertically) {
                AgentCup(run.icon, side = IconSize.display)
                Text(run.name, style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
            }
            run.title?.let { Text(it, style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary)) }
            StatusLine(run, now)
        }
        run.brief?.let { Fold(stringResource(R.string.info_task), taskOpen, { taskOpen = !taskOpen }, previews = true) { Text(it, style = MokunText.chrome(TypeSize.label), maxLines = if (taskOpen) Int.MAX_VALUE else TASK_PREVIEW_LINES, overflow = TextOverflow.Ellipsis) } }
        run.report?.let { Fold(stringResource(R.string.info_report), reportOpen, { reportOpen = !reportOpen }) { Text(it, style = MokunText.prose(TypeSize.label)) } }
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
