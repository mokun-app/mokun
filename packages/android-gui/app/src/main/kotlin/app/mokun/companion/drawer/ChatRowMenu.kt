package app.mokun.companion.drawer

import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.res.stringResource
import app.mokun.client.wire.SessionSummary
import app.mokun.companion.R
import app.mokun.companion.chats.ChatRowAction
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunTextField
import app.mokun.design.icons.AppGlyphs
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TypeSize

/** The menu of a row's actions, opened by a long press. */
@Composable
fun ChatRowMenu(expanded: Boolean, onDismiss: () -> Unit, actions: List<ChatRowAction>, onPick: (ChatRowAction) -> Unit) {
    val colors = MokunTheme.colors
    DropdownMenu(expanded = expanded && actions.isNotEmpty(), onDismissRequest = onDismiss, containerColor = colors.panelBackground) {
        actions.forEach { action ->
            DropdownMenuItem(
                text = {
                    Text(
                        actionLabel(action),
                        style = MokunText.chrome(TypeSize.body, color = if (action == ChatRowAction.Delete) colors.danger else colors.ink),
                    )
                },
                leadingIcon = { MokunIcon(glyphOf(action), null, size = IconSize.large, tint = if (action == ChatRowAction.Delete) colors.danger else colors.inkSecondary) },
                onClick = {
                    onDismiss()
                    onPick(action)
                },
            )
        }
    }
}

private fun glyphOf(action: ChatRowAction): Int = when (action) {
    ChatRowAction.Pin, ChatRowAction.Unpin -> AppGlyphs.Pin
    ChatRowAction.Archive -> AppGlyphs.Archive
    ChatRowAction.Restore -> AppGlyphs.Restore
    ChatRowAction.Rename -> AppGlyphs.Rename
    ChatRowAction.Delete -> AppGlyphs.Trash
}

/** Which dialog a row's action opened: Delete asks, Rename takes a title. */
sealed interface RowDialog {
    data class Rename(val session: SessionSummary) : RowDialog

    data class Delete(val session: SessionSummary) : RowDialog
}

/** The dialogs of the row actions that need one; every other action runs at once. */
@Composable
fun RowDialogs(dialog: RowDialog?, onDismiss: () -> Unit, onRename: (SessionSummary, String) -> Unit, onDelete: (SessionSummary) -> Unit) {
    when (dialog) {
        is RowDialog.Delete -> MokunDialog(
            title = stringResource(R.string.delete_chat_title),
            message = stringResource(R.string.delete_chat_message),
            confirmLabel = stringResource(R.string.action_delete),
            dismissLabel = stringResource(R.string.action_cancel),
            destructive = true,
            onConfirm = {
                onDelete(dialog.session)
                onDismiss()
            },
            onDismiss = onDismiss,
        )
        is RowDialog.Rename -> RenameDialog(dialog.session, onDismiss, onRename)
        null -> Unit
    }
}

@Composable
private fun RenameDialog(session: SessionSummary, onDismiss: () -> Unit, onRename: (SessionSummary, String) -> Unit) {
    var text by remember(session.id) { mutableStateOf(session.title.orEmpty()) }
    MokunDialog(
        title = stringResource(R.string.rename_chat_title),
        confirmLabel = stringResource(R.string.action_save),
        dismissLabel = stringResource(R.string.action_cancel),
        onConfirm = {
            val title = text.trim()
            if (title.isNotEmpty()) onRename(session, title)
            onDismiss()
        },
        onDismiss = onDismiss,
        body = { MokunTextField(text, { text = it }, stringResource(R.string.rename_chat_hint)) },
    )
}
