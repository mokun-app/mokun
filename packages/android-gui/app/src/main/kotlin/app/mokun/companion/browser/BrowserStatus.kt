package app.mokun.companion.browser

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** The lines between the address and the page: who drives, what the page's log says, what went wrong and the way out of it. */
@Composable
internal fun StatusLines(ui: BrowserUi, model: BrowserViewModel) {
    val colors = MokunTheme.colors
    val state = ui.state
    Column(Modifier.fillMaxWidth()) {
        if (!ui.connected) Line(stringResource(R.string.browser_not_connected), colors.warning)
        if (state != null) {
            if (state.agentActing || state.userDriving) {
                BrowserAgentDock(state, onStop = model::stopRun, onDrive = model::drive)
            } else if (state.lastAction != null) {
                Line(state.lastAction.label, colors.inkMuted, maxLines = 1, align = TextAlign.Center)
            }
            ui.diagnostics?.let { DiagnosticsHint(it) }
            // The certificate warning covering the page already says why it did not load.
            val error = state.loadError
            if (error != null && state.certificate == null) {
                Line(stringResource(R.string.browser_load_failed, error.message), colors.danger)
                error.task?.let { BrowserLoadTask(it) }
            }
            if (state.activeTabCrashed) CrashedRow(model)
        }
        if (state?.certificate == null) ui.notice?.let { NoticeLine(it, model) }
    }
}

@Composable
private fun Line(text: String, color: Color, modifier: Modifier = Modifier, maxLines: Int = 3, align: TextAlign = TextAlign.Start) {
    Text(
        text, modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s4),
        style = MokunText.chrome(TypeSize.caption, color = color), maxLines = maxLines, overflow = TextOverflow.Ellipsis, textAlign = align,
    )
}

@Composable
private fun NoticeLine(notice: BrowserUi.Notice, model: BrowserViewModel) {
    val text = when (notice) {
        BrowserUi.Notice.OpenFailed -> stringResource(R.string.browser_open_failed)
        BrowserUi.Notice.AnswerFailed -> stringResource(R.string.browser_answer_failed)
        BrowserUi.Notice.NotConnected -> stringResource(R.string.browser_not_connected)
        is BrowserUi.Notice.Reason -> notice.text
    }
    val dismiss = stringResource(R.string.browser_dismiss)
    // Tapping the line dismisses it; its own touch target is the full 48 dp the iPhone keeps.
    Line(
        text, MokunTheme.colors.danger,
        Modifier.heightIn(min = TouchTarget).clickable(role = Role.Button, onClick = model::dismissNotice).semantics { onClick(dismiss) { model.dismissNotice(); true } }.testTag("BrowserNotice"),
    )
}

@Composable
private fun CrashedRow(model: BrowserViewModel) {
    Row(Modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s6), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Space.s8)) {
        Text(stringResource(R.string.browser_crashed), Modifier.weight(1f), style = MokunText.chrome(TypeSize.caption))
        MokunButton(stringResource(R.string.browser_reload), { model.navigateAction("reload") }, Modifier.testTag("BrowserCrashedReload"), look = ButtonLook.Bordered)
    }
}

/** What the page's log holds: counts only, the rows stay on the computer. */
@Composable
internal fun DiagnosticsHint(diagnostics: BrowserDiagnostics) {
    val parts = buildList {
        if (diagnostics.errors > 0) add(pluralStringResource(R.plurals.browser_errors, diagnostics.errors, diagnostics.errors))
        if (diagnostics.failedRequests > 0) add(pluralStringResource(R.plurals.browser_requests_failed, diagnostics.failedRequests, diagnostics.failedRequests))
    }
    if (parts.isNotEmpty()) Line(parts.joinToString(" · "), MokunTheme.colors.inkMuted, Modifier.testTag("BrowserDiagnostics"), maxLines = 2)
}

/** The dev-server task behind a failed page: command, state and the last output lines. Read only; starting it again stays on the computer. */
@Composable
internal fun BrowserLoadTask(task: BrowserDevTask) {
    val colors = MokunTheme.colors
    val status = when {
        task.running -> stringResource(R.string.browser_task_running)
        task.exitCode != null -> stringResource(R.string.browser_task_exit, task.exitCode)
        task.signal != null -> stringResource(R.string.browser_task_signal, task.signal)
        else -> stringResource(R.string.browser_task_exited)
    }
    SelectionContainer {
        Column(Modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s4).testTag("BrowserLoadTask"), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(task.command, style = MokunText.mono(TypeSize.micro, colors.ink).copy(fontWeight = FontWeight.SemiBold), maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(status, style = MokunText.chrome(TypeSize.caption, color = colors.inkMuted))
            if (task.log.isNotEmpty()) {
                Text(task.log.joinToString("\n"), style = MokunText.mono(TypeSize.micro), maxLines = 6, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
