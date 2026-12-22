package app.mokun.speech

import app.mokun.kit.speech.ReadAloudEffect
import app.mokun.kit.speech.ReadAloudMachine
import app.mokun.kit.speech.ReadAloudProblem
import app.mokun.kit.speech.ReadAloudState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow

/**
 * Read aloud, one message at a time, with offline voices only. [state] says which message is being read (the
 * transcript shows its stop control) and which one just failed. Call it from the main thread. A tap on the
 * message being read stops it; leaving the chat calls [stop] with its messages' ids.
 */
public class ReadAloudSession(
    private val voice: VoiceEngine,
    private val focus: ReadingFocus,
    /** The language of a message, or null when the detector is not sure; the device's language is used then. */
    private val languageOf: (String) -> String?,
) {
    private val machine = ReadAloudMachine()
    private val _state = MutableStateFlow(machine.state)

    public val state: StateFlow<ReadAloudState> = _state

    init {
        voice.sink = object : VoiceSink {
            override fun started(run: Int, index: Int) = Unit

            override fun done(run: Int, index: Int) {
                machine.sentenceDone(run, index)
                publish()
            }

            override fun failed(run: Int, problem: VoiceProblem) {
                perform(if (problem == VoiceProblem.Declined) machine.stop() else machine.failed(run, problemOf(problem)))
                publish()
            }
        }
    }

    /** Reads [messageId]'s [text] (Markdown), or stops it when it is the message being read. */
    public fun speak(messageId: String, text: String) {
        val wasReading = machine.state.messageId == messageId
        val tag = if (wasReading) null else languageOf(text)
        val effects = machine.toggle(messageId, text, tag)
        if (effects.any { it is ReadAloudEffect.Speak } && !focus.acquire(onLost = ::stop)) {
            perform(machine.failed(machine.currentRun, ReadAloudProblem.Failed))
        } else {
            perform(effects)
        }
        publish()
    }

    /** Stops reading; with [messageId], only when that message is the one being read. */
    public fun stop(messageId: String? = null) {
        perform(machine.stop(messageId))
        publish()
    }

    public fun release() {
        stop()
        voice.shutdown()
    }

    private fun problemOf(problem: VoiceProblem): ReadAloudProblem = when (problem) {
        VoiceProblem.NoVoice -> ReadAloudProblem.NoOfflineVoice
        VoiceProblem.Unavailable -> ReadAloudProblem.Unavailable
        VoiceProblem.NoSpace -> ReadAloudProblem.NoSpace
        VoiceProblem.Declined, VoiceProblem.Failed -> ReadAloudProblem.Failed
    }

    private fun perform(effects: List<ReadAloudEffect>) {
        for (effect in effects) {
            when (effect) {
                is ReadAloudEffect.Speak -> voice.speak(effect.run, 0, effect.sentences, effect.languageTag)
                ReadAloudEffect.StopSpeaking -> voice.stop()
            }
        }
    }

    private fun publish() {
        _state.value = machine.state
        if (!machine.state.speaking) focus.release()
    }
}
