package app.mokun.companion.share

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import app.mokun.companion.chat.composer.ComposerModel

/** Takes a waiting share into the draft on screen: its text into the field, its files as attachments, then lets the copies go. */
@Composable
internal fun ShareIntoDraft(model: ComposerModel) {
    val context = LocalContext.current
    val inbox = remember(context) { ShareStorage.inbox(context) }
    val pending by inbox.pending.collectAsState()
    LaunchedEffect(pending?.id, model) {
        val share = pending ?: return@LaunchedEffect
        val draft = inbox.draftOf(share)
        model.append(draft.text)
        if (draft.photos.isNotEmpty()) model.photos(draft.photos).join()
        if (draft.documents.isNotEmpty()) model.documents(draft.documents).join()
        inbox.release(share.id)
    }
}
