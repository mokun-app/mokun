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
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.companion.agents.AgentCup
import app.mokun.companion.chat.markdown.MarkdownEnv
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
internal fun rememberNow(ticking: Boolean): Long {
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
    val uri = LocalUriHandler.current
    val env = remember(uri) { MarkdownEnv(onLink = { url -> runCatching { uri.openUri(url) } }) }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Space.s20, vertical = Space.s12).testTag("InfoAgentDetail"), verticalArrangement = Arrangement.spacedBy(Space.s16)) {
        Row(Modifier.clickable(role = Role.Button, onClick = onBack).padding(vertical = Space.s4), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s4)) {
            MokunIcon(AppGlyphs.CaretLeft, null, size = IconSize.toolbar, tint = colors.inkSecondary)
            Text(stringResource(R.string.info_agents), style = MokunText.chrome(TypeSize.label, color = colors.inkSecondary))
        }
        AgentRunBody(run, env)
    }
}
