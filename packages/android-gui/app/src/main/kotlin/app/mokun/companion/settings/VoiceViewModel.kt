package app.mokun.companion.settings

import androidx.compose.runtime.Immutable
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import app.mokun.companion.speech.ComputerSpeech
import app.mokun.companion.speech.VoiceHub
import app.mokun.kit.speech.SpeechTerms
import app.mokun.kit.speech.SpeechVoice
import app.mokun.kit.speech.SpeechVoiceLabel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/** What the page knows of the computer's voices. */
internal enum class VoiceLoad {
    /** Waiting for the first answer. */
    Loading,

    /** The computer did not answer. */
    Failed,

    /** The computer answered but offers no voice. */
    Empty,
    Ready,
}

@Immutable
internal data class VoiceUi(
    val load: VoiceLoad = VoiceLoad.Loading,
    /** The voices in the order of the picker: many languages first. */
    val voices: List<SpeechVoice> = emptyList(),
    /** The stored voice; null is automatic. */
    val voiceId: String? = null,
    val speed: Double = 1.0,
    val speeds: List<Double> = emptyList(),
    /** Bytes the downloaded voices hold on this phone. */
    val diskBytes: Long = 0,
    val terms: SpeechTerms? = null,
)

/** The voice and pace of the computer's settings, the voices on this phone, and what removes them. */
internal class VoiceViewModel(private val hub: VoiceHub, private val speech: ComputerSpeech) : ViewModel() {
    private val answered = MutableStateFlow(false)

    val ui: StateFlow<VoiceUi> = combine(speech.status, hub.store.diskBytes, answered) { status, disk, done ->
        when {
            status == null -> VoiceUi(if (done) VoiceLoad.Failed else VoiceLoad.Loading, diskBytes = disk)
            status.voices.isEmpty() -> VoiceUi(VoiceLoad.Empty, diskBytes = disk, terms = status.terms)
            else -> VoiceUi(
                VoiceLoad.Ready, SpeechVoiceLabel.ordered(status.voices), status.settings.voiceId, status.settings.speed,
                SpeechVoiceLabel.speeds(status.settings.speed), disk, status.terms,
            )
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), VoiceUi())

    init {
        viewModelScope.launch {
            hub.store.refresh()
            speech.refresh()
            answered.value = true
        }
    }

    fun setVoice(voiceId: String?) {
        val now = ui.value
        viewModelScope.launch { speech.setPreferences(voiceId, now.speed) }
    }

    fun setSpeed(speed: Double) {
        val now = ui.value
        viewModelScope.launch { speech.setPreferences(now.voiceId, speed) }
    }

    /** Deletes every downloaded voice; the engine is unloaded first, so no file is open while it goes. */
    fun removeAll() {
        hub.synthesizer.unload()
        viewModelScope.launch { hub.store.removeAll() }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}
