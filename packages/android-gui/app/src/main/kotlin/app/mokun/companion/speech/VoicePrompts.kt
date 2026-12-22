package app.mokun.companion.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechTerms
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/** A question the voice puts to the person before it goes on. */
internal sealed interface VoicePrompt {
    /** The model terms, before the first use. */
    data class Consent(val terms: SpeechTerms) : VoicePrompt

    /** A voice of [bytes] comes from the computer. */
    data class Download(val engine: SpeechEngine, val bytes: Long) : VoicePrompt
}

/** One open question at a time; a new one answers the one before it with a no. */
internal class VoicePrompts {
    private val _current = MutableStateFlow<VoicePrompt?>(null)
    private var pending: CompletableDeferred<Boolean>? = null

    val current: StateFlow<VoicePrompt?> = _current

    suspend fun ask(prompt: VoicePrompt): Boolean {
        pending?.complete(false)
        val answer = CompletableDeferred<Boolean>()
        pending = answer
        _current.value = prompt
        try {
            return answer.await()
        } finally {
            if (pending === answer) {
                pending = null
                _current.value = null
            }
        }
    }

    fun answer(yes: Boolean) {
        pending?.complete(yes)
    }
}
