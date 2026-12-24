package app.mokun.companion.shell

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import app.mokun.client.connection.ConnectionState
import app.mokun.companion.chat.asks.AsksPane
import app.mokun.companion.chat.composer.ComposerPane
import app.mokun.companion.chat.transcript.TranscriptPane
import app.mokun.companion.chats.folderAway
import app.mokun.companion.code.CodePage
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.Space
import kotlinx.coroutines.launch

/**
 * The chat card: the transcript with the greeting of an empty draft, the pending asks and the
 * composer. A code target also mounts [CodePage], the entry of the code surface's own views.
 */
@Composable
fun ChatCardBody(
    chat: ChatHandle,
    shell: ShellActions,
    modifier: Modifier = Modifier,
) {
    val target = chat.target
    val shownChat = (target as? ChatTarget.Chat)?.session?.id
    LaunchedEffect(chat.connection, shownChat) {
        chat.connection.show(shownChat)
        // A message the computer would not take while another chat was open there may go now.
        if (chat.connection.state.value == ConnectionState.Connected) chat.hostHandle.keeping?.flush(chat.outboxSurface, chat.connection.actions)
    }
    val scope = rememberCoroutineScope()
    // A chat whose folder is away has no runtime to open: its kept transcript stays readable instead.
    val away = chat.hostHandle.chats.folderAway(shownChat)
    val touched = Modifier.onTouch(chat.connection) { scope.launch { chat.connection.refocus() } }
    Box(modifier.fillMaxSize().then(touched).windowInsetsPadding(WindowInsets.navigationBars.union(WindowInsets.ime))) {
        Column(Modifier.fillMaxSize()) {
            Box(Modifier.weight(1f).fillMaxSize()) {
                TranscriptPane(chat, shell)
                if (target is ChatTarget.Draft) {
                    NewChatGreeting(isCode = target.code != null, key = target.viewId, Modifier.padding(top = LocalChatTopInset.current + Space.s64))
                }
                if (!away) target.repo?.let { CodePage(chat, it, shell) }
                DockFade(Modifier.align(Alignment.BottomCenter))
            }
            AsksPane(chat, shell)
            ComposerPane(chat, shell)
        }
    }
}

/** Reports the start of every gesture on this content and leaves the gesture to whatever it lands on. */
private fun Modifier.onTouch(key: Any, report: () -> Unit): Modifier = pointerInput(key) {
    awaitEachGesture {
        awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        report()
    }
}

/** The transcript thins out toward the composer instead of ending on an edge. */
@Composable
private fun DockFade(modifier: Modifier) {
    val ground = MokunTheme.colors.windowBackground
    Box(modifier.fillMaxWidth().height(Space.s16).background(Brush.verticalGradient(listOf(ground.copy(alpha = 0f), ground))))
}
