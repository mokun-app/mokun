package app.mokun.companion.chats

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.companion.outbox.OutboxStore
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.TypeSize
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** Reads the list anew while any chat of it is marked: nothing tells the phone that a folder is back. */
suspend fun ChatListRepository.rereadIfAway() {
    if (sessions.value.any { it.unavailable }) refresh()
}

/**
 * [rereadIfAway] at once, then again for as long as the chat on screen, [openChat], is marked, with the growing
 * pause a waiting message is retried at. Runs until cancelled.
 */
suspend fun ChatListRepository.rereadWhileAway(
    openChat: String?,
    firstPauseMs: Long = OutboxStore.FIRST_RETRY_MS,
    lastPauseMs: Long = OutboxStore.LAST_RETRY_MS,
) {
    rereadIfAway()
    if (openChat == null) return
    val away = sessions.map { rows -> rows.any { it.id == openChat && it.unavailable } }
    while (true) {
        away.first { it }
        var pause = firstPauseMs
        while (away.first()) {
            delay(pause)
            if (away.first()) refresh()
            pause = minOf(pause * 2, lastPauseMs)
        }
    }
}

/** Whether the chat [sessionId] is listed as one that cannot run now; false for a draft. */
@Composable
fun ChatListRepository.folderAway(sessionId: String?): Boolean {
    val rows by sessions.collectAsState()
    return rows.any { it.id == sessionId && it.unavailable }
}

/** What a chat's row and the open chat say while its folder is away. */
@Composable
fun folderAwayText(): String = stringResource(R.string.code_folder_unavailable, hostNoun())

@Composable
fun FolderAwayLine(modifier: Modifier = Modifier) {
    Text(folderAwayText(), modifier, style = MokunText.chrome(TypeSize.caption, color = MokunTheme.colors.inkMuted))
}
