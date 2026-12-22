package app.mokun.companion.shell

import app.mokun.client.connection.ConnectionState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import app.mokun.companion.browser.BrowserPage
import app.mokun.companion.chat.asks.AsksPane
import app.mokun.companion.chat.composer.ComposerPane
import app.mokun.companion.chat.transcript.TranscriptPane
import app.mokun.companion.code.CodePage
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions

/**
 * The chat card: the banner, the transcript with the greeting of an empty draft, the pending asks and the
 * composer. A code target also mounts [CodePage], the entry of the code surface's own views.
 */
@Composable
fun ChatCardBody(
    chat: ChatHandle,
    banner: ConnectionBanner,
    onBannerAction: (StopAction) -> Unit,
    shell: ShellActions,
    showsBrowser: Boolean,
    onBrowserClosed: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val target = chat.target
    val shownChat = (target as? ChatTarget.Chat)?.session?.id
    LaunchedEffect(chat.connection, shownChat) {
        chat.connection.show(shownChat)
        // A message the computer would not take while another chat was open there may go now.
        if (chat.connection.state.value == ConnectionState.Connected) chat.hostHandle.keeping?.flush(chat.outboxSurface, chat.connection.actions)
    }
    Box(modifier.fillMaxSize().windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))) {
        Column(Modifier.fillMaxSize()) {
            ConnectionBannerView(banner, onBannerAction)
            Box(Modifier.weight(1f).fillMaxSize()) {
                TranscriptPane(chat, shell)
                if (target is ChatTarget.Draft) {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { NewChatGreeting(isCode = target.code != null, key = target.viewId) }
                }
                target.repo?.let { CodePage(chat, it, shell) }
            }
            AsksPane(chat, shell)
            ComposerPane(chat, shell)
        }
        if (showsBrowser) BrowserPage(chat, shell, onBrowserClosed)
    }
}
