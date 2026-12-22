package app.mokun.companion.speech

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import app.mokun.companion.R
import app.mokun.design.icons.MokunIcon
import app.mokun.design.theme.MokunTheme
import app.mokun.design.tokens.IconSize
import app.mokun.design.tokens.TouchTarget
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import app.mokun.client.api.SendResult
import app.mokun.client.connection.ConnectionState
import app.mokun.client.wire.CompanionState
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.shell.ChatTarget
import app.mokun.kit.speech.AnswerMessage
import app.mokun.kit.speech.AnswerSnapshot
import app.mokun.kit.speech.TalkAvailability
import app.mokun.speech.OnDeviceRecognizer
import app.mokun.speech.TalkHost
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn

/** The shown chat as talk mode's host: words go out as ordinary messages, the answer is read off the state stream. */
internal class ChatTalkHost(private val chat: ChatHandle, private val sessionId: String, scope: CoroutineScope) : TalkHost {
    override val snapshots: StateFlow<AnswerSnapshot> = chat.connection.store.state
        .filter { it.sessionId == sessionId }
        .map(::snapshotOf)
        .stateIn(scope, SharingStarted.Eagerly, snapshotOf(chat.connection.store.state.value))

    override suspend fun send(text: String, clientMessageId: String): Boolean =
        chat.connection.actions.sendMessage(text, clientMessageId = clientMessageId, sessionId = sessionId) is SendResult.Sent

    private fun snapshotOf(state: CompanionState): AnswerSnapshot = AnswerSnapshot(
        generating = state.sessionId == sessionId && state.generating == true,
        streamingText = state.streamingText.takeIf { state.sessionId == sessionId },
        messages = if (state.sessionId != sessionId) emptyList() else state.messages.orEmpty()
            .filter { it.role == "assistant" && !it.text.isNullOrBlank() }
            .map { AnswerMessage(it.id, it.text.orEmpty()) },
        awaitingAsk = state.sessionId == sessionId && (state.pendingPermission != null || state.pendingUserInput != null),
    )
}

/** The id of the chat talk mode would talk to: an existing chat, never a draft. */
internal fun ChatHandle.talkSessionId(): String? = (target as? ChatTarget.Chat)?.session?.id

/**
 * Whether the composer offers the talk button: the computer answers, the chat exists, the field is empty and
 * the phone has a recognizer that runs on the device. The button is never drawn dead.
 */
@Composable
internal fun rememberCanTalk(chat: ChatHandle, composerEmpty: Boolean): Boolean {
    val context = LocalContext.current
    val connection by chat.connection.state.collectAsState()
    val recognizer = remember(context) { OnDeviceRecognizer(context).isAvailable() }
    return TalkAvailability.canTalk(
        connected = connection is ConnectionState.Connected,
        chatExists = chat.talkSessionId() != null,
        composerEmpty = composerEmpty,
        recognizerOnDevice = recognizer,
    )
}

/** The composer's "Speak" control: a neutral round button that starts talk mode; drawn only where [rememberCanTalk]. */
@Composable
internal fun TalkButton(onClick: () -> Unit, modifier: Modifier = Modifier) {
    val colors = MokunTheme.colors
    val label = stringResource(R.string.talk_speak)
    Box(
        modifier
            .size(TouchTarget)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(40.dp).clip(CircleShape).background(colors.panelMuted), contentAlignment = Alignment.Center) {
            MokunIcon(SpeechGlyphs.Waveform, null, size = IconSize.large)
        }
    }
}
