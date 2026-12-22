package app.mokun.companion.chat.asks

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import app.mokun.design.tokens.TouchTarget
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
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.composer.ComposerGlyphs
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
            Text(stringResource(R.string.asks_plan_title), Modifier.weight(1f), style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold))
            PlanPill(
                stringResource(if (busy) R.string.asks_plan_approving else R.string.asks_plan_approve),
                colors.accent.copy(alpha = ACCENT_WASH), colors.accent, !busy, Modifier.testTag("PlanApprove"),
            ) { onApprove() }
        }
        Text(stringResource(R.string.asks_plan_note), style = MokunText.chrome(TypeSize.badge, color = colors.inkMuted))
        if (asking) {
            Row(horizontalArrangement = Arrangement.spacedBy(Space.s8), verticalAlignment = Alignment.Bottom) {
                MokunTextField(
                    value = feedback,
                    onValueChange = { feedback = it },
                    placeholder = stringResource(R.string.asks_plan_feedback_hint),
                    singleLine = false,
                    radius = Radius.control,
                    modifier = Modifier.weight(1f),
                )
                val ready = !busy && feedback.isNotBlank()
                PlanPill(
                    stringResource(if (busy) R.string.asks_plan_sending else R.string.asks_plan_request_changes),
                    colors.chromeFill, colors.ink, ready,
                ) { onRequestChanges(feedback.trim()) }
            }
        } else {
            Text(
                stringResource(R.string.asks_plan_request_changes),
                style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold),
                modifier = Modifier.defaultMinSize(minHeight = TouchTarget).clickable(enabled = !busy, role = Role.Button) { asking = true }.wrapContentHeight(Alignment.CenterVertically),
            )
        }
        notice?.let { Text(it.text(context, hostKind), style = MokunText.chrome(TypeSize.badge, color = colors.danger)) }
    }
}

/** The card's capsule: a quiet fill with the words in one tone, a touch target tall. */
@Composable
private fun PlanPill(text: String, fill: Color, ink: Color, enabled: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    Box(Modifier.defaultMinSize(minHeight = TouchTarget), contentAlignment = Alignment.Center) {
        Text(
            text,
            style = MokunText.chrome(TypeSize.caption, FontWeight.SemiBold, if (enabled) ink else ink.copy(alpha = DISABLED_ALPHA)),
            modifier = modifier.background(fill, CircleShape).clickable(enabled = enabled, role = Role.Button, onClick = onClick).padding(horizontal = Space.s10, vertical = Space.s6),
        )
    }
}

/** Opacity of the approve capsule's fill. @provenance design */
private const val ACCENT_WASH = 0.14f

/** Opacity of a capsule's words while it cannot be pressed. @provenance design */
private const val DISABLED_ALPHA = 0.4f
