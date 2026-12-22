package app.mokun.speech

import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkRoute

/** Why a listening session ended. */
public enum class ListeningEnd {
    /** The recognizer finished its utterance. */
    Normal,

    /** It heard nothing: no match, or the speech timeout. */
    NoSpeech,

    /** The recognizer was busy; trying again in a moment can work. */
    Busy,
    NoMicrophone,
    PermissionDenied,

    /** The language's pack is not on the device. */
    LanguageMissing,

    /** No recognizer that works on the device, or it needs the network. */
    Unavailable,
    Other,
}

/** What one listening session reports; every call carries the session number of the request it answers. */
public sealed interface ListeningEvent {
    public data object Ready : ListeningEvent

    public data class Partial(val text: String) : ListeningEvent

    public data class Final(val text: String) : ListeningEvent

    /** The microphone's loudness, 0..1. */
    public data class Level(val value: Float) : ListeningEvent

    public data class Ended(val reason: ListeningEnd) : ListeningEvent
}

/** What a recognizer session needs to know. */
public data class ListeningRequest(
    val session: Int,
    val languageTag: String,
    /** Sound comes from the app's own tap (voice communication source, echo cancelled) instead of the recognizer's microphone. */
    val ownTap: Boolean = false,
)

/**
 * A speech recognizer that runs on the device. One session hears one stretch of speech; results arrive on
 * the main thread through [onEvent]. There is no implementation that sends sound to a server.
 */
public interface ListeningEngine {
    /** Whether a recognizer that works on the device exists; false means dictation and talk are not offered. */
    public fun isAvailable(): Boolean

    public var onEvent: (session: Int, ListeningEvent) -> Unit

    public fun start(request: ListeningRequest)

    /** Stop taking sound; the recognizer still delivers the words it holds, then ends. */
    public fun stopCapture()

    /** End now; nothing more is delivered. */
    public fun cancel()

    public fun release()

    /** Whether the recognizer takes sound from the app's own tap (so echo cancellation can apply to it). */
    public val supportsOwnTap: Boolean

    /** Whether the echo canceller of the own tap is on; before the tap opens, whether the device has one. */
    public val cancellerOn: Boolean

    /** The languages whose packs are installed; null when the platform cannot tell. */
    public suspend fun installedLanguages(): List<String>?

    /** Asks the system to download [languageTag]'s pack; false when this device cannot. */
    public fun downloadLanguage(languageTag: String): Boolean
}

/** Why a voice could not speak a request. */
public enum class VoiceProblem {
    /** No voice that works without the network is installed for the language. */
    NoVoice,

    /** The voice files are not on the phone and the computer cannot give them now. */
    Unavailable,

    /** The phone has no room for the voice files. */
    NoSpace,

    /** The person turned down the download or the terms: nothing to report. */
    Declined,
    Failed,
}

/** What a voice reports; [run] and [index] name the sentence of the request that was spoken. */
public interface VoiceSink {
    public fun started(run: Int, index: Int)

    public fun done(run: Int, index: Int)

    public fun failed(run: Int, problem: VoiceProblem)
}

/** Text to speech with offline voices only. Calls come from the main thread. */
public interface VoiceEngine {
    public var sink: VoiceSink?

    /** The loudness of what is being said, 0..1; null when this voice cannot tell. */
    public val level: Float? get() = null

    /** Queues [sentences] after what is already queued; [firstIndex] numbers the first one. */
    public fun speak(run: Int, firstIndex: Int, sentences: List<String>, languageTag: String?)

    /** Drops everything queued and stops the sentence being said. */
    public fun stop()

    public fun shutdown()
}

/** What the device's audio does around us. Events go to [onEvent] on the main thread. */
public interface AudioEnvironment {
    public var onEvent: (TalkEvent) -> Unit

    /** Takes the audio for a conversation (listening and speaking); false if the system refuses. */
    public fun acquire(): Boolean

    public fun currentRoute(): TalkRoute

    public fun release()
}
