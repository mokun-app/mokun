package app.mokun.companion.speech

import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import app.mokun.companion.R
import app.mokun.kit.speech.PauseReason
import app.mokun.kit.speech.TalkFailure
import app.mokun.kit.speech.TalkNote
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState

/** The one line under the being that names what it is doing. */
@Composable
internal fun phaseLabel(state: TalkState): String = stringResource(
    when (state.phase) {
        TalkPhase.Starting -> R.string.talk_starting
        TalkPhase.Listening -> R.string.talk_listening
        TalkPhase.Thinking -> if (state.awaitingAsk) R.string.talk_waiting_answer else R.string.talk_thinking
        TalkPhase.Speaking -> R.string.talk_speaking
        TalkPhase.Paused -> R.string.talk_paused
        TalkPhase.Failed, TalkPhase.Ended -> R.string.talk_end
    },
)

@Composable
internal fun failureText(failure: TalkFailure?): String = stringResource(
    when (failure) {
        TalkFailure.MicrophoneDenied -> R.string.speech_mic_denied
        TalkFailure.NoMicrophone -> R.string.speech_no_microphone
        TalkFailure.RecognizerUnavailable -> R.string.talk_fail_recognizer
        TalkFailure.VoiceUnavailable -> R.string.speech_voice_failed
        TalkFailure.AudioTaken -> R.string.talk_fail_audio
        TalkFailure.RecognizerFailed, null -> R.string.talk_fail_unexpected
    },
)

@Composable
internal fun noteText(note: TalkNote): String = stringResource(
    when (note) {
        TalkNote.TapToInterrupt -> R.string.talk_note_tap
        TalkNote.SendFailed -> R.string.talk_note_send_failed
    },
)

@Composable
internal fun pauseText(reason: PauseReason?): String = stringResource(
    if (reason == PauseReason.RouteLost) R.string.talk_pause_route else R.string.talk_pause_interrupted,
)
