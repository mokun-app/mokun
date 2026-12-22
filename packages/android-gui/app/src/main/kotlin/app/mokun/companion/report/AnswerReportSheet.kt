package app.mokun.companion.report

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import app.mokun.companion.R
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.GroupCard
import app.mokun.design.components.GroupDivider
import app.mokun.design.components.GroupFooter
import app.mokun.design.components.GroupRow
import app.mokun.design.components.GroupSwitchRow
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunSheet
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.report.AnswerReport
import app.mokun.kit.report.ReportReason
import kotlinx.coroutines.launch

/** The answer somebody reports, and the model the chat runs on. */
internal data class ReportedAnswer(val text: String, val model: String?)

/** What the person has entered so far. */
private class ReportDraft {
    var reason by mutableStateOf<ReportReason?>(null)
    var note by mutableStateOf("")
    var withAnswer by mutableStateOf(false)
    var sending by mutableStateOf(false)
    var outcome by mutableStateOf<ReportOutcome?>(null)
}

/** Reports one answer to the people who make Mokun. It says what is sent before anything is. */
@Composable
internal fun AnswerReportSheet(answer: ReportedAnswer, onOpenLink: (String) -> Unit, onDismiss: () -> Unit, sender: ReportSender = ReportSender.Default) {
    val draft = remember(answer) { ReportDraft() }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val app = remember(context) { "Android ${context.packageManager.getPackageInfo(context.packageName, 0).versionName.orEmpty()}".trim() }
    val locale = LocalConfiguration.current.locales[0].language
    MokunSheet(onDismiss, full = true) {
        if (draft.outcome == ReportOutcome.Sent) {
            Received(onDismiss)
        } else {
            ReportForm(draft, AnswerReport.modelName(answer.model), hasText = answer.text.isNotBlank(), onOpenLink) { reason ->
                draft.sending = true
                draft.outcome = null
                scope.launch {
                    val report = AnswerReport.of(reason, answer.model, app, locale, draft.note, answer.text.takeIf { draft.withAnswer })
                    draft.outcome = sender.send(report)
                    draft.sending = false
                }
            }
        }
    }
}

@Composable
private fun ReportForm(draft: ReportDraft, model: String, hasText: Boolean, onOpenLink: (String) -> Unit, onSend: (ReportReason) -> Unit) {
    val privacy = stringResource(R.string.report_privacy_url)
    Column(Modifier.imePadding().verticalScroll(rememberScrollState()).navigationBarsPadding().testTag("AnswerReportSheet")) {
        Title(stringResource(R.string.report_title))
        Reasons(draft.reason) { draft.reason = it }
        MokunTextField(
            draft.note, { if (it.length <= AnswerReport.MAX_NOTE) draft.note = it }, stringResource(R.string.report_note),
            Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s16).testTag("ReportNote"), singleLine = false,
        )
        if (hasText) GroupCard { GroupSwitchRow(stringResource(R.string.report_with_answer), draft.withAnswer, { draft.withAnswer = it }, Modifier.testTag("ReportWithAnswer")) }
        GroupFooter(stringResource(R.string.report_what_is_sent, model))
        MokunButton(stringResource(R.string.report_privacy), { onOpenLink(privacy) }, Modifier.padding(horizontal = Space.s24), look = ButtonLook.Quiet)
        draft.outcome?.let { Failure(it) }
        MokunButton(
            stringResource(if (draft.sending) R.string.report_sending else R.string.report_send), { draft.reason?.let(onSend) },
            Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s12).testTag("ReportSend"),
            enabled = draft.reason != null && !draft.sending,
        )
    }
}

@Composable
private fun Title(text: String) {
    Text(text, Modifier.semantics { heading() }.padding(horizontal = Space.s20, vertical = Space.s12), style = MokunText.chrome(TypeSize.heading, FontWeight.SemiBold))
}

@Composable
private fun Reasons(chosen: ReportReason?, onChoose: (ReportReason) -> Unit) {
    GroupCard(Modifier.selectableGroup()) {
        ReportReason.entries.forEachIndexed { index, reason ->
            if (index > 0) GroupDivider(Space.s20)
            GroupRow(
                stringResource(reason.label()),
                Modifier.selectable(reason == chosen, role = Role.RadioButton) { onChoose(reason) }.testTag("reason-${reason.wire}"),
                trailing = { if (reason == chosen) MokunIcon(AppGlyphs.Check, null) },
            )
        }
    }
}

private fun ReportReason.label(): Int = when (this) {
    ReportReason.Dangerous -> R.string.report_reason_dangerous
    ReportReason.Hateful -> R.string.report_reason_hateful
    ReportReason.Sexual -> R.string.report_reason_sexual
    ReportReason.Misleading -> R.string.report_reason_misleading
    ReportReason.Other -> R.string.report_reason_other
}

@Composable
private fun Failure(outcome: ReportOutcome) {
    Text(
        stringResource(if (outcome == ReportOutcome.Offline) R.string.report_offline else R.string.report_refused),
        Modifier.semantics { liveRegion = LiveRegionMode.Polite }.padding(horizontal = Space.s20, vertical = Space.s4),
        style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.danger),
    )
}

@Composable
private fun Received(onDone: () -> Unit) {
    Column(Modifier.navigationBarsPadding().testTag("ReportReceived"), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
        Column(Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite }) {
            Title(stringResource(R.string.report_received))
            Text(stringResource(R.string.report_no_reply), Modifier.padding(horizontal = Space.s20), style = MokunText.chrome(TypeSize.body, color = MokunTheme.colors.inkSecondary))
        }
        MokunButton(stringResource(R.string.report_done), onDone, Modifier.fillMaxWidth().padding(horizontal = Space.s20, vertical = Space.s12))
    }
}
