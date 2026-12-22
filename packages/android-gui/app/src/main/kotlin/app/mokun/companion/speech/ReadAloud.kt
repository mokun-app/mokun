package app.mokun.companion.speech

import android.content.Context
import android.widget.Toast
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import app.mokun.companion.R
import app.mokun.kit.speech.ReadAloudProblem
import app.mokun.kit.speech.ReadAloudState
import app.mokun.client.connection.CompanionConnection
import app.mokun.speech.AndroidAudioFocus
import app.mokun.speech.AndroidVoice
import app.mokun.speech.AudioTrackPlayer
import app.mokun.speech.LocalVoice
import app.mokun.speech.PlatformLanguageDetector
import app.mokun.speech.ReadAloudSession
import app.mokun.speech.VoiceUse
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * Read aloud for the transcript: one message at a time, in the voice of the computer's settings, spoken on this
 * phone (the voice files come once from the computer). The phone's own text to speech stands in only for a
 * computer that has no voice files. The engine starts at the first request. [speak] is `TranscriptCallbacks.onSpeak`.
 */
@Stable
internal class ReadAloud(private val context: Context, private val scope: CoroutineScope, connection: CompanionConnection) {
    private val hub = VoiceHub.of(context)
    private val speech = hub.speechFor(connection)
    private val detector by lazy { PlatformLanguageDetector(context) }
    private val session by lazy {
        val voice = LocalVoice(scope, speech, hub.synthesizer, AudioTrackPlayer(VoiceUse.ReadAloud), fallback = AndroidVoice(context))
        ReadAloudSession(voice, AndroidAudioFocus(context)) { detector.languageOf(it) }.also { created ->
            scope.launch { created.state.collect { _state.value = it } }
        }
    }
    private var created = false
    private val _state = MutableStateFlow(ReadAloudState())

    /** Which message is being read, and the problem of the last one. */
    val state: StateFlow<ReadAloudState> = _state

    /** Reads the message, or stops it when it is the one being read. */
    fun speak(messageId: String, text: String) {
        created = true
        session.speak(messageId, text)
    }

    /** Stops reading; with [messageId], only when that message is the one being read (a chat that closes passes its own). */
    fun stop(messageId: String? = null) {
        if (created) session.stop(messageId)
    }

    internal fun release() {
        if (created) session.release()
    }
}

/**
 * The read-aloud holder of the screen it is called from: it stops when the app leaves the screen and frees the voice
 * with it. It also draws what the voice asks the person (terms, a big download) and the progress of a download.
 */
@Composable
internal fun rememberReadAloud(connection: CompanionConnection): ReadAloud {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val readAloud = remember(context, connection) { ReadAloud(context, scope, connection) }
    VoicePromptHost(remember(context) { VoiceHub.of(context) }) { readAloud.stop() }
    val state by readAloud.state.collectAsState()
    LaunchedEffect(state.problemRun) {
        val text = when (state.problem) {
            ReadAloudProblem.NoOfflineVoice -> R.string.speech_no_voice
            ReadAloudProblem.Unavailable -> R.string.voice_host_unavailable
            ReadAloudProblem.NoSpace -> R.string.voice_no_space
            ReadAloudProblem.Failed -> R.string.speech_voice_failed
            null -> return@LaunchedEffect
        }
        Toast.makeText(context, text, Toast.LENGTH_LONG).show()
    }
    val owner = LocalLifecycleOwner.current
    DisposableEffect(owner, readAloud) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) readAloud.stop() }
        owner.lifecycle.addObserver(observer)
        onDispose {
            owner.lifecycle.removeObserver(observer)
            readAloud.release()
        }
    }
    return readAloud
}
