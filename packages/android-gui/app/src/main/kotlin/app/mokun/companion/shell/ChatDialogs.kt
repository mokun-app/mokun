package app.mokun.companion.shell

import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.companion.chat.info.ChatInfoSheet
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.components.MokunDialog
import app.mokun.design.components.MokunSheet
import app.mokun.design.components.MokunTextField

/** The info of the chat as a bottom sheet on a narrow window. */
@Composable
fun InfoSheetHost(chat: ChatHandle, shell: ShellActions, onDismiss: () -> Unit) {
    MokunSheet(onDismiss) { ChatInfoSheet(chat, shell, onDismiss, Modifier.fillMaxWidth().heightIn(min = 240.dp)) }
}

/** The info of the chat as the third column of a wide window. */
@Composable
fun InfoHost(chat: ChatHandle, shell: ShellActions, onDismiss: () -> Unit) {
    ChatInfoSheet(chat, shell, onDismiss)
}

/** The rename dialog of the open chat and the question before an incognito chat is left. */
@Composable
fun ChatDialogs(dialogs: ChatDialogState, target: ChatTarget, pending: ChatTarget?, vm: ShellViewModel) {
    if (dialogs.rename && target is ChatTarget.Chat) {
        var text by remember(target.session.id) { mutableStateOf(target.session.title.orEmpty()) }
        MokunDialog(
            title = stringResource(R.string.rename_chat_title),
            confirmLabel = stringResource(R.string.action_save),
            dismissLabel = stringResource(R.string.action_cancel),
            onConfirm = {
                if (text.isNotBlank()) vm.renameOpenChat(text.trim())
                dialogs.rename = false
            },
            onDismiss = { dialogs.rename = false },
            body = { MokunTextField(text, { text = it }, stringResource(R.string.rename_chat_hint)) },
        )
    }
    if (pending != null) {
        MokunDialog(
            title = stringResource(R.string.incognito_leave_title),
            message = stringResource(R.string.incognito_leave_message),
            confirmLabel = stringResource(R.string.incognito_leave_confirm),
            dismissLabel = stringResource(R.string.action_cancel),
            destructive = true,
            onConfirm = vm::confirmLeave,
            onDismiss = vm::cancelLeave,
        )
    }
}
