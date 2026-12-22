package app.mokun.speech

import app.mokun.kit.speech.SpeechPlayback
import java.io.File

/** What the local voice needs from the app and the computer behind it. */
public interface VoiceHost {
    /**
     * Gets the computer's voice settings and, the first time, the person's yes to the model terms. Null: go on;
     * otherwise the reason the voice cannot speak ([VoiceProblem.Declined] when the person said no).
     */
    public suspend fun prepare(): VoiceProblem?

    /** The voice and pace of the computer's settings, read for every chunk. */
    public fun playback(): SpeechPlayback

    /**
     * The folder of [engine]'s model files, on the phone and current. Throws what the store throws
     * ([app.mokun.kit.speech.SpeechPlanFailure], [SpeechModelDeclined], [app.mokun.kit.speech.SpeechInstallFailure], an I/O error).
     */
    public suspend fun folderOf(engine: app.mokun.kit.speech.SpeechEngine): File
}
