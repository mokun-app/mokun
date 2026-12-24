package app.mokun.companion.outbox

import android.content.ClipData
import android.content.ClipboardManager
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.mokun.client.wire.HostKind
import app.mokun.companion.R
import app.mokun.companion.chat.asks.hostName
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Radius
import app.mokun.design.tokens.Space
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize
import app.mokun.kit.outbox.OutboxItem

/**
 * The messages that wait for the computer, above the composer: each can be pulled back into the composer to
 * edit ([onEdit] gets the text and the id, which is then withdrawn) or cancelled until it is sent. One whose
 * chat no longer exists can be copied or deleted ([onCancel]); once its chat is back it is sent only on
 * [onRetry]. Draws nothing while none waits.
 */
@Composable
fun OutboxList(
    items: List<OutboxItem>,
    refusals: Map<String, Refusal>,
    hostKind: HostKind,
    onEdit: (OutboxItem) -> Unit,
    onCancel: (OutboxItem) -> Unit,
    onRetry: (OutboxItem) -> Unit,
    modifier: Modifier = Modifier,
) {
    if (items.isEmpty()) return
    Column(modifier.fillMaxWidth().padding(horizontal = Space.s12, vertical = Space.s6).testTag("outbox-list"), verticalArrangement = Arrangement.spacedBy(Space.s6)) {
        for (item in items) key(item.id) { OutboxRowView(item, refusals[item.id], hostKind, onEdit, onCancel, onRetry) }
    }
}

@Composable
private fun OutboxRowView(
    item: OutboxItem,
    refusal: Refusal?,
    kind: HostKind,
    onEdit: (OutboxItem) -> Unit,
    onCancel: (OutboxItem) -> Unit,
    onRetry: (OutboxItem) -> Unit,
) {
    val colors = MokunTheme.colors
    val shape = RoundedCornerShape(Radius.control)
    val host = hostName(LocalContext.current, kind)
    Row(
        Modifier.fillMaxWidth().background(colors.panelBackground, shape).border(BorderStroke(1.dp, colors.borderSoft), shape).padding(start = Space.s12),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Space.s4),
    ) {
        Column(Modifier.weight(1f).padding(vertical = Space.s6), verticalArrangement = Arrangement.spacedBy(Space.s2)) {
            Text(item.text, style = MokunText.chrome(TypeSize.label), maxLines = 2, overflow = TextOverflow.Ellipsis)
            val state = when {
                item.chatGone -> stringResource(R.string.outbox_chat_gone, host)
                refusal != null -> refusal.reason ?: stringResource(R.string.outbox_refused, host)
                item.held -> stringResource(R.string.outbox_refused, host)
                else -> stringResource(R.string.outbox_waiting, host)
            }
            val notSent = item.chatGone || item.held || refusal != null
            Text(
                state,
                style = MokunText.chrome(TypeSize.caption, color = if (notSent) colors.danger else colors.inkMuted),
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (item.chatGone) {
            StrandedButtons(item, onCancel)
        } else {
            if (item.held) {
                val retry = stringResource(R.string.action_retry)
                RowButton(retry, retry) { onRetry(item) }
            }
            RowButton(stringResource(R.string.outbox_edit), stringResource(R.string.outbox_edit_cd)) { onEdit(item) }
            RowButton(stringResource(R.string.outbox_cancel), stringResource(R.string.outbox_cancel_cd)) { onCancel(item) }
        }
    }
}

/** A message without a chat can only be copied out or deleted. */
@Composable
private fun StrandedButtons(item: OutboxItem, onDelete: (OutboxItem) -> Unit) {
    val context = LocalContext.current
    val copy = stringResource(R.string.composer_copy)
    val delete = stringResource(R.string.action_delete)
    RowButton(copy, copy) {
        context.getSystemService(ClipboardManager::class.java).setPrimaryClip(ClipData.newPlainText(null, item.text))
    }
    RowButton(delete, delete) { onDelete(item) }
}

@Composable
private fun RowButton(label: String, description: String, onClick: () -> Unit) {
    Box(
        Modifier
            .heightIn(min = TouchTarget)
            .clickable(role = Role.Button, onClick = onClick)
            .clearAndSetSemantics { contentDescription = description }
            .padding(horizontal = Space.s8),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, style = MokunText.chrome(TypeSize.label, FontWeight.Medium, MokunTheme.colors.inkSecondary))
    }
}
