package app.mokun.kit.speech

/** Where talk mode is. [Paused] and the microphone mute are separate from the phase a person sees as the being's. */
public enum class TalkPhase { Starting, Listening, Thinking, Speaking, Paused, Failed, Ended }

/** Why talk mode stands still without the person asking. */
public enum class PauseReason {
    /** A call, an alarm or another app holds the audio for a while: talk goes on by itself when it lets go. */
    Interrupted,

    /** The headphones went away: the answer would suddenly play aloud, so it waits for a tap. */
    RouteLost,
}

/** Why talk mode could not start or had to end. */
public enum class TalkFailure {
    MicrophoneDenied,
    NoMicrophone,
    RecognizerUnavailable,
    RecognizerFailed,
    VoiceUnavailable,
    AudioTaken,
}

/** A standing fact the screen shows instead of nothing. */
public enum class TalkNote {
    /** No echo cancellation on this output: the microphone is closed while the answer plays; tap to interrupt. */
    TapToInterrupt,
    SendFailed,
}

/** What the screen draws. */
public data class TalkState(
    val phase: TalkPhase = TalkPhase.Starting,
    val muted: Boolean = false,
    val pause: PauseReason? = null,
    val failure: TalkFailure? = null,
    /** What the person is saying right now; empty between utterances. */
    val liveText: String = "",
    /** The last words handed on. */
    val lastUserText: String = "",
    /** The answer's sentences so far, [heard] of them said completely. */
    val answer: List<String> = emptyList(),
    val heard: Int = 0,
    /** The index of the sentence being said, -1 when none. */
    val speakingIndex: Int = -1,
    /** The voice can be interrupted by speaking over it; otherwise by a tap. */
    val fullDuplex: Boolean = false,
    /** The person cut the answer off and has not handed on new words yet. */
    val interrupted: Boolean = false,
    val awaitingAsk: Boolean = false,
    val notes: Set<TalkNote> = emptySet(),
) {
    val isOver: Boolean get() = phase == TalkPhase.Failed || phase == TalkPhase.Ended
}

/** The timers the driver keeps for the machine. */
public enum class TalkTimer { Submit, EchoTail, RestartListening }

/** What the machine asks the platform to do. */
public sealed interface TalkEffect {
    /** Listen for one utterance; results carry [session]. */
    public data class StartListening(val session: Int) : TalkEffect

    public data object StopListening : TalkEffect

    public data class Speak(val index: Int, val text: String) : TalkEffect

    public data object StopSpeaking : TalkEffect

    /** Hand the person's words to the chat. */
    public data class Send(val text: String, val clientMessageId: String) : TalkEffect

    public data class Arm(val timer: TalkTimer, val delayMs: Long) : TalkEffect

    public data class Disarm(val timer: TalkTimer) : TalkEffect

    /** Everything is down: the driver releases audio focus, the screen and the recognizer. */
    public data object Close : TalkEffect
}

/** What happens to the machine. */
public sealed interface TalkEvent {
    /** The recognizer and the voice are ready; [fullDuplex] is the listening-while-speaking decision for the route. */
    public data class Started(val route: TalkRoute, val cancellerWorks: Boolean) : TalkEvent

    public data class Failed(val reason: TalkFailure) : TalkEvent

    public data class Heard(val session: Int, val text: String, val isFinal: Boolean, val atMs: Long) : TalkEvent

    /**
     * The recognizer's session ended; [error]: it ended on a problem, [fatal]: one that trying again cannot
     * fix, [silent]: it heard nothing (a quiet room is no problem, the next session starts after a pause).
     */
    public data class ListeningEnded(
        val session: Int,
        val error: Boolean = false,
        val fatal: Boolean = false,
        val silent: Boolean = false,
    ) : TalkEvent

    public data class Level(val value: Float, val atMs: Long) : TalkEvent

    public data class TimerFired(val timer: TalkTimer, val atMs: Long) : TalkEvent

    public data class Sent(val accepted: Boolean) : TalkEvent

    public data class Answer(val update: AnswerUpdate, val awaitingAsk: Boolean) : TalkEvent

    public data class SentenceStarted(val index: Int) : TalkEvent

    public data class SentenceDone(val index: Int) : TalkEvent

    public data object SpeakingFailed : TalkEvent

    /** Another app or a call took the audio; [permanent] when the system will not give it back. */
    public data class FocusLost(val permanent: Boolean) : TalkEvent

    public data object FocusGained : TalkEvent

    public data object BecomingNoisy : TalkEvent

    public data class RouteChanged(val route: TalkRoute, val cancellerWorks: Boolean) : TalkEvent

    public data object ToggleMute : TalkEvent

    /** A tap on the answer or the being: stop speaking and listen. */
    public data object Interrupt : TalkEvent

    public data object Resume : TalkEvent

    /** The person ended it, or the app left the screen. */
    public data object End : TalkEvent
}

/** Whether talk mode can start from here. */
public object TalkAvailability {
    public fun canTalk(connected: Boolean, composerEmpty: Boolean, recognizerOnDevice: Boolean): Boolean =
        connected && composerEmpty && recognizerOnDevice
}
