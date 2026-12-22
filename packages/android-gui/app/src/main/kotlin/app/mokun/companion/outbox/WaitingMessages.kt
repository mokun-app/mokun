package app.mokun.companion.outbox

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import app.mokun.client.wire.HostKind
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.shell.ChatTarget

/** The waiting messages of the chat on screen, over its store; [onTakeBack] gets the text of one taken back to edit. */
@Composable
internal fun WaitingMessages(chat: ChatHandle, kind: HostKind, onTakeBack: (String) -> Unit) {
    val store = chat.hostHandle.keeping?.outbox ?: return
    val id = (chat.target as? ChatTarget.Chat)?.session?.id ?: return
    val items by remember(store, id) { store.itemsOf(id) }.collectAsState(emptyList())
    val refusals by store.refusals.collectAsState()
    OutboxList(
        items, refusals, kind,
        onEdit = { item -> store.withdraw(item.id); onTakeBack(item.text) },
        onCancel = { store.withdraw(it.id) },
    )
}
