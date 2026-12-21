package app.mokun.companion.chat.asks

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
import app.mokun.design.components.ButtonLook
import app.mokun.design.components.MokunButton
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TypeSize

/**
 * The plan-approval card on a plan-mode turn. The computer owns the decision: approve leaves plan mode and
 * admits the turn that carries the plan out; request changes stays in plan mode and sends the feedback.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun PlanApprovalCard(
    busy: Boolean,
    notice: AsksNotice?,
    hostKind: HostKind,
    onApprove: () -> Unit,
    onRequestChanges: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    RejectObscuredTouches()
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.bubble)
    var asking by rememberSaveable { mutableStateOf(false) }
    var feedback by rememberSaveable { mutableStateOf("") }
    val context = androidx.compose.ui.platform.LocalContext.current
    Column(
        modifier.fillMaxWidth().background(colors.panelBackground, shape).border(1.dp, colors.borderSoft, shape).padding(Space.s10),
        verticalArrangement = Arrangement.spacedBy(Space.s8),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.CenterVertically) {
            MokunIcon(ComposerGlyphs.ListChecks, null, size = IconSize.title, tint = colors.inkSecondary)
            Text(stringResource(R.string.asks_plan_title), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold))
        }
        Text(stringResource(R.string.asks_plan_note), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
        if (asking) {
            MokunTextField(
                value = feedback,
                onValueChange = { feedback = it },
                placeholder = stringResource(R.string.asks_plan_feedback_hint),
                singleLine = false,
                radius = Radius.control,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalArrangement = Arrangement.spacedBy(Space.s8)) {
            MokunButton(
                stringResource(if (busy) R.string.asks_plan_approving else R.string.asks_plan_approve),
                onClick = { if (!busy) onApprove() },
                enabled = !busy,
            )
            if (asking) {
                MokunButton(
                    stringResource(if (busy) R.string.asks_plan_sending else R.string.asks_plan_request_changes),
                    onClick = { if (!busy && feedback.isNotBlank()) onRequestChanges(feedback.trim()) },
                    look = ButtonLook.Bordered,
                    enabled = !busy && feedback.isNotBlank(),
                )
            } else {
                MokunButton(stringResource(R.string.asks_plan_request_changes), onClick = { asking = true }, look = ButtonLook.Bordered, enabled = !busy)
            }
        }
        notice?.let { Text(it.text(context, hostKind), style = MokunText.chrome(TypeSize.badge, color = colors.danger)) }
    }
}
