package app.mokun.companion.outbox

import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import app.mokun.client.wire.HostKind
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.shell.ChatTarget
import kotlinx.coroutines.flow.flowOf

/**
 * The waiting messages of the chat on screen, over its store; [onTakeBack] gets the text of one taken back to
 * edit. Messages whose chat no longer exists stand above them on every chat and on a new one.
 */
@Composable
internal fun WaitingMessages(chat: ChatHandle, kind: HostKind, onTakeBack: (String) -> Unit) {
    val store = chat.hostHandle.keeping?.outbox ?: return
    val id = (chat.target as? ChatTarget.Chat)?.session?.id
    val stranded by remember(store) { store.stranded }.collectAsState(emptyList())
    val items by remember(store, id) { id?.let(store::itemsOf) ?: flowOf(emptyList()) }.collectAsState(emptyList())
    val refusals by store.refusals.collectAsState()
    OutboxList(
        stranded + items, refusals, kind,
        onEdit = { item -> store.withdraw(item.id); onTakeBack(item.text) },
        onCancel = { store.withdraw(it.id) },
        // A held message stands in its own chat only, so this chat's connection is the one that takes it.
        onRetry = { store.retry(it.id, chat.connection.actions.asOutboxSender()) },
    )
}
