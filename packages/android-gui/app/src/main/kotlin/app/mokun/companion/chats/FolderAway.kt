package app.mokun.companion.chats

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.companion.hosts.hostNoun
import app.mokun.design.theme.MokunText
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.TypeSize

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
