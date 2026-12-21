package app.mokun.companion.chat.transcript

import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.Row
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.platform.testTag
import app.mokun.client.wire.ChatMessage
import app.mokun.companion.R
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TouchTarget
import app.mokun.design.tokens.TypeSize

/** What a long press on a message may offer. */
internal enum class MenuAction { Copy, Share, Regenerate, Edit, Restore }

/** The menu's rules: copy and share always, then what the runtime offers on the row while the chat is idle. */
internal object MessageMenu {
    fun actions(message: ChatMessage, generating: Boolean): List<MenuAction> = buildList {
        add(MenuAction.Copy)
        add(MenuAction.Share)
        if (message.offers("regenerate", generating)) add(MenuAction.Regenerate)
        if (message.offers("edit", generating)) add(MenuAction.Edit)
        if (message.offers("rewind", generating) && !message.checkpointRunId.isNullOrEmpty()) add(MenuAction.Restore)
    }
}

/** The actions a row's menu and action line carry out. */
internal class RowActions(
    val copy: (ChatMessage) -> Unit,
    val share: (ChatMessage) -> Unit,
    val regenerate: (ChatMessage) -> Unit,
    val edit: (ChatMessage) -> Unit,
    val restore: (ChatMessage) -> Unit,
    val speak: ((ChatMessage) -> Unit)?,
)

@Composable
internal fun MessageMenuView(message: ChatMessage, generating: Boolean, expanded: Boolean, onDismiss: () -> Unit, actions: RowActions) {
    val items = MessageMenu.actions(message, generating)
    DropdownMenu(expanded, onDismiss, containerColor = MokunTheme.colors.panelBackground, modifier = Modifier.testTag("MessageMenu")) {
        items.forEach { action ->
            val (label, glyph, run) = when (action) {
                MenuAction.Copy -> Triple(R.string.tr_copy, TranscriptGlyphs.copy, actions.copy)
                MenuAction.Share -> Triple(R.string.tr_share, TranscriptGlyphs.share, actions.share)
                MenuAction.Regenerate -> Triple(R.string.tr_regenerate, TranscriptGlyphs.regenerate, actions.regenerate)
                MenuAction.Edit -> Triple(R.string.tr_edit, TranscriptGlyphs.edit, actions.edit)
                MenuAction.Restore -> Triple(R.string.tr_restore_here, TranscriptGlyphs.restore, actions.restore)
            }
            DropdownMenuItem(
                text = {
                    Row { Text(stringResource(label), style = MokunText.chrome(TypeSize.body, color = if (action == MenuAction.Restore) MokunTheme.colors.danger else MokunTheme.colors.ink)) }
                },
                leadingIcon = { MokunIcon(glyph, null, size = IconSize.toolbar, tint = MokunTheme.colors.inkSecondary) },
                onClick = {
                    onDismiss()
                    run(message)
                },
                modifier = Modifier.defaultMinSize(minHeight = TouchTarget).testTag("menu-${action.name}"),
            )
        }
    }
}
