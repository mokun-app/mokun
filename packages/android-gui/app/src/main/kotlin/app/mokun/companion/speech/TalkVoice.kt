package app.mokun.companion.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.speech.SpeechModelDeclined
import app.mokun.speech.VoiceProblem
import java.util.concurrent.CancellationException

/**
 * Gets the voice ready before a conversation starts, so the first answer waits neither for the terms nor for a
 * download. [VoiceProblem.Declined] when the person said no to either; any other trouble is left to the first
 * sentence (the system voice stands in for a computer without voice files).
 */
internal suspend fun warmVoice(speech: ComputerSpeech): VoiceProblem? {
    speech.prepare()?.takeIf { it == VoiceProblem.Declined }?.let { return it }
    return try {
        speech.folderOf(SpeechEngine.Supertonic)
        null
    } catch (e: CancellationException) {
        throw e
    } catch (_: SpeechModelDeclined) {
        VoiceProblem.Declined
    } catch (_: Exception) {
        null
    }
}
