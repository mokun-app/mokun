package app.mokun.companion.speech

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.mokun.companion.seam.ChatHandle
import app.mokun.companion.seam.ShellActions
import app.mokun.design.theme.MokunTheme
import app.mokun.kit.merge.RecognizerLocale
import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkFailure
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState
import app.mokun.speech.AndroidAudioEnvironment
import app.mokun.speech.AndroidVoice
import app.mokun.speech.AudioTrackPlayer
import app.mokun.speech.LocalVoice
import app.mokun.speech.VoiceUse
import app.mokun.speech.Canceller
import app.mokun.speech.OnDeviceRecognizer
import app.mokun.speech.TalkSession
import app.mokun.speech.VoiceProblem
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow

/**
 * The full-screen conversation over [chat]: the person speaks, the words go to the chat as ordinary messages,
 * the answer is read off the state stream sentence by sentence. It ends by itself when the app leaves the
 * screen or the chat changes, and calls [onClose] once it is over.
 */
@Composable
fun TalkModeScreen(chat: ChatHandle, shell: ShellActions, onClose: () -> Unit) {
    val sessionId = chat.talkSessionId()
    if (sessionId == null) {
        LaunchedEffect(Unit) { onClose() }
        return
    }
    val scope = rememberCoroutineScope()
    val permission = rememberMicrophonePermission()
    val context = LocalContext.current
    val hub = remember(context) { VoiceHub.of(context) }
    var session by remember { mutableStateOf<TalkSession?>(null) }
    var refused by remember { mutableStateOf<TalkFailure?>(null) }
    LaunchedEffect(sessionId) {
        val allowed = permission.ensure()
        if (allowed.cancelled) return@LaunchedEffect onClose()
        if (!allowed.granted) return@LaunchedEffect run { refused = TalkFailure.MicrophoneDenied }
        val engine = OnDeviceRecognizer(context)
        val tag = recognizerLanguage(engine)
        if (tag == null) {
            engine.release()
            refused = TalkFailure.RecognizerUnavailable
            return@LaunchedEffect
        }
        val speech = hub.speechFor(chat.connection)
        if (warmVoice(speech) == VoiceProblem.Declined) {
            engine.release()
            return@LaunchedEffect onClose()
        }
        session = buildSession(context, engine, ChatTalkHost(chat, sessionId, scope), tag, scope, hub, speech).also { it.start() }
    }
    val live = session
    val state by (live?.state ?: remember { MutableStateFlow(TalkState()) }).collectAsState()
    val level by (live?.level ?: remember { MutableStateFlow(0f) }).collectAsState()
    val shown = refused?.let { TalkState(phase = TalkPhase.Failed, failure = it) } ?: state
    val end = { if (live == null || shown.isOver) onClose() else live.dispatch(TalkEvent.End) }
    TalkLifecycle(live, shown, shell.currentSessionId == sessionId, onClose)
    BackHandler(onBack = end)
    VoicePromptHost(hub, onCancelDownload = end)
    TalkSurface(
        shown, level,
        onInterrupt = { live?.dispatch(TalkEvent.Interrupt) },
        onResume = { live?.dispatch(TalkEvent.Resume) },
        onMute = { live?.dispatch(TalkEvent.ToggleMute) },
        onEnd = end,
    )
}

/** What the screen shows for one [TalkState]; no platform in it, so it renders in tests. */
@Composable
internal fun TalkSurface(
    state: TalkState,
    level: Float,
    onInterrupt: () -> Unit,
    onResume: () -> Unit,
    onMute: () -> Unit,
    onEnd: () -> Unit,
) {
    Column(Modifier.fillMaxSize().background(MokunTheme.colors.windowBackground).windowInsetsPadding(WindowInsets.safeDrawing)) {
        TalkStage(state, level, onInterrupt, onResume, Modifier.weight(1f))
        TalkDock(state, onMute, onEnd, onEnd)
    }
}

/** Keeps the screen on, ends the conversation when the app leaves the screen or the chat changes, closes when over. */
@Composable
private fun TalkLifecycle(session: TalkSession?, state: TalkState, sameChat: Boolean, onClose: () -> Unit) {
    val view = LocalView.current
    DisposableEffect(view) {
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = false }
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, session) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) session?.dispatch(TalkEvent.End) }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            session?.dispatch(TalkEvent.End)
        }
    }
    LaunchedEffect(sameChat) { if (!sameChat) session?.dispatch(TalkEvent.End) }
    LaunchedEffect(state.phase) { if (state.phase == TalkPhase.Ended) onClose() }
}

/** The first preferred language whose pack is installed (the first preferred one where the platform cannot tell); null when none is. */
private suspend fun recognizerLanguage(engine: OnDeviceRecognizer): String? {
    if (!engine.isAvailable()) return null
    val preferred = preferredLanguages()
    val installed = engine.installedLanguages() ?: return preferred.firstOrNull() ?: "en"
    return RecognizerLocale.pick(preferred, installed)
}

private fun buildSession(
    context: android.content.Context,
    engine: OnDeviceRecognizer,
    host: ChatTalkHost,
    languageTag: String,
    scope: CoroutineScope,
    hub: VoiceHub,
    speech: ComputerSpeech,
): TalkSession = TalkSession(
    scope = scope,
    listening = engine,
    // The answer plays on the voice-communication path: that is the one the microphone's echo canceller listens to.
    voice = LocalVoice(scope, speech, hub.synthesizer, AudioTrackPlayer(VoiceUse.Talk), fallback = AndroidVoice(context)),
    audio = AndroidAudioEnvironment(context, cancellerOn = { engine.cancellerOn }),
    host = host,
    languageTag = languageTag,
    clock = SystemClock::elapsedRealtime,
    cancellerAvailable = Canceller.isAvailable(),
)
