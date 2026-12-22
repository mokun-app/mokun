package app.mokun.companion.automations

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.seam.HostHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunDialog
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.flow.map

/** Entry point of this page, opened over the main screen; the shell draws the bar above it and [onBack] closes it. */
@Composable
fun AutomationsPage(host: HostHandle, shell: ShellActions, onBack: () -> Unit, modifier: Modifier = Modifier) {
    val calls = remember(host) { AgentsCalls(AgentsLine.over(host.connection.actions)) { host.connection.refreshState() } }
    val model = viewModel<AutomationsViewModel>(key = "automations/${host.host.id}") {
        AutomationsViewModel(calls, host.connection.store.state.map { it.agentsStatus })
    }
    val ui by model.ui.collectAsState()
    AutomationsContent(ui, model, shell, modifier)
}

/** The page over its state; the entry point above only wires the computer in. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AutomationsContent(ui: AutomationsUi, model: AutomationsViewModel, shell: ShellActions, modifier: Modifier = Modifier) {
    val open = { id: String, title: String? -> shell.openChat(SessionSummary(id = id, title = title, kind = "chat")) }
    PullToRefreshBox(isRefreshing = ui.refreshing, onRefresh = model::refresh, modifier = modifier.fillMaxSize().testTag("AutomationsPage")) {
        LazyColumn(Modifier.fillMaxSize().testTag("AutomationsList"), contentPadding = androidx.compose.foundation.layout.PaddingValues(bottom = Space.s32)) {
            if (ui.canPauseAll) item(key = "menu") { AllMenu(ui, model) }
            if (ui.paused) item(key = "paused") { PausedBanner(ui, model) }
            waitingSection(ui, model, open)
            resultsSection(ui, model, open)
            agentsSection(ui, model, open)
        }
    }
    Dialogs(ui, model)
}

@Composable
private fun AllMenu(ui: AutomationsUi, model: AutomationsViewModel) {
    var open by remember { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s8), horizontalArrangement = Arrangement.End) {
        Box {
            IconAction(AppGlyphs.More, stringResource(R.string.automations_more_all), { open = true }, Modifier.testTag("AutomationsMenu"))
            DropdownMenu(open, { open = false }) {
                val label = stringResource(if (ui.paused) R.string.automations_resume_all else R.string.automations_pause_all)
                DropdownMenuItem(
                    text = { Text(label, style = MokunText.chrome(TypeSize.body)) },
                    enabled = AutomationsUi.ALL !in ui.busy,
                    onClick = { open = false; model.setAllPaused(!ui.paused) },
                    modifier = Modifier.testTag("AutomationsPauseAll"),
                )
            }
        }
    }
}

@Composable
private fun PausedBanner(ui: AutomationsUi, model: AutomationsViewModel) {
    val colors = MokunTheme.colors
    Column(
        Modifier.fillMaxWidth().padding(horizontal = Space.s16, vertical = Space.s8).cardLook().padding(Space.s16),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            MokunIcon(AppGlyphs.Clock, null, size = IconSize.large)
            Text(stringResource(R.string.automations_paused_title), style = MokunText.chrome(TypeSize.callout, FontWeight.SemiBold))
        }
        Text(stringResource(R.string.automations_paused_body), style = MokunText.chrome(TypeSize.caption, color = colors.inkSecondary))
        MokunButton(
            stringResource(R.string.automations_resume_all), { model.setAllPaused(false) },
            Modifier.testTag("AutomationsResumeAll"), look = ButtonLook.Bordered, enabled = AutomationsUi.ALL !in ui.busy,
        )
    }
}

@Composable
private fun Dialogs(ui: AutomationsUi, model: AutomationsViewModel) {
    ui.ending?.let { item ->
        MokunDialog(
            title = stringResource(R.string.automations_end_title),
            confirmLabel = stringResource(R.string.automations_end_run),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = model::confirmEnd,
            onDismiss = model::dismissEnd,
            message = stringResource(R.string.automations_end_message, item.title),
            destructive = true,
        )
    }
    ui.notice?.let { failure ->
        MokunDialog(
            title = stringResource(R.string.automations_notice_title),
            confirmLabel = stringResource(R.string.automations_notice_ok),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = model::dismissNotice,
            onDismiss = model::dismissNotice,
            message = failureText(failure),
        )
    }
}

/** The raised card the sections draw their groups on. */
@Composable
internal fun Modifier.cardLook(): Modifier {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.card)
    return this.background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape)
}

internal fun LazyListScope.sectionTitle(key: String, title: @Composable () -> String) {
    item(key = key) { app.mokun.design.components.SectionHeader(title(), Modifier.padding(top = Space.s8), horizontalPadding = Space.s24) }
}
