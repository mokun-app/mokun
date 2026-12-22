package app.mokun.kit.speech

public enum class DictationPhase { Idle, Starting, Listening, Finishing }

/** Why dictation did not start or stopped; the screen says it once, in its own words. */
public sealed interface DictationProblem {
    /** The microphone permission is refused ([permanently]: the system will not ask again, only Settings can change it). */
    public data class PermissionDenied(val permanently: Boolean) : DictationProblem

    /** No recognizer that works on the device: audio is never sent to a server instead. */
    public data object NoOnDeviceRecognizer : DictationProblem

    /** The language's pack is not on the device; [languageTag] can be downloaded. */
    public data class LanguageMissing(val languageTag: String) : DictationProblem

    public data object NoMicrophone : DictationProblem

    public data object Failed : DictationProblem
}

public data class DictationState(
    val phase: DictationPhase = DictationPhase.Idle,
    /** Everything said in this dictation so far: finished sessions plus the one that is still being heard. */
    val transcript: String = "",
    val problem: DictationProblem? = null,
) {
    val active: Boolean get() = phase != DictationPhase.Idle
}

public sealed interface DictationEffect {
    public data object EnsurePermission : DictationEffect

    public data class Begin(val session: Int) : DictationEffect

    /** Stop taking sound; the recognizer delivers the words it still holds. */
    public data object StopCapture : DictationEffect

    public data object Cancel : DictationEffect

    public data class ArmGrace(val ms: Long) : DictationEffect

    public data object DisarmGrace : DictationEffect
}

public sealed interface DictationEvent {
    /** A tap on the microphone: starts, or stops and keeps what was said. */
    public data object Toggle : DictationEvent

    /** Ends at once; what the recognizer had not finished is dropped. */
    public data object Cancel : DictationEvent

    public data class Permission(val granted: Boolean, val permanentlyDenied: Boolean = false) : DictationEvent

    public data class Ready(val session: Int) : DictationEvent

    public data class Partial(val session: Int, val text: String) : DictationEvent

    public data class Final(val session: Int, val text: String) : DictationEvent

    public data class SessionEnded(val session: Int, val problem: DictationProblem? = null, val silent: Boolean = false) : DictationEvent

    /** A call, another app or the app leaving the screen. */
    public data object Interrupted : DictationEvent

    public data object GraceElapsed : DictationEvent
}

/**
 * Dictation into the composer: one recognizer session per stretch of speech, restarted after each end of
 * speech so a long text goes on; two silent sessions in a row end it. Stopping keeps the words and gives
 * the recognizer [GRACE_MS] for the last ones.
 */
public class DictationMachine {
    public var state: DictationState = DictationState()
        private set

    private var session = 0
    private var committed = ""
    private var partial = ""
    private var silentSessions = 0

    public fun handle(event: DictationEvent): List<DictationEffect> {
        val effects = mutableListOf<DictationEffect>()
        when (event) {
            DictationEvent.Toggle -> toggle(effects)
            DictationEvent.Cancel -> cancel(effects)
            is DictationEvent.Permission -> permission(event, effects)
            is DictationEvent.Ready -> if (event.session == session && state.phase == DictationPhase.Starting) setPhase(DictationPhase.Listening)
            is DictationEvent.Partial -> if (event.session == session) heard(event.text, final = false)
            is DictationEvent.Final -> if (event.session == session) heard(event.text, final = true)
            is DictationEvent.SessionEnded -> if (event.session == session) ended(event, effects)
            DictationEvent.Interrupted -> if (state.phase == DictationPhase.Listening) finish(effects)
            DictationEvent.GraceElapsed -> if (state.phase == DictationPhase.Finishing) stop(effects, keepPartial = true)
        }
        return effects
    }

    private fun setPhase(phase: DictationPhase) {
        state = state.copy(phase = phase)
    }

    private fun toggle(effects: MutableList<DictationEffect>) {
        when (state.phase) {
            DictationPhase.Idle -> {
                committed = ""
                partial = ""
                silentSessions = 0
                state = DictationState(phase = DictationPhase.Starting)
                effects += DictationEffect.EnsurePermission
            }
            DictationPhase.Listening -> finish(effects)
            DictationPhase.Starting, DictationPhase.Finishing -> Unit
        }
    }

    private fun permission(event: DictationEvent.Permission, effects: MutableList<DictationEffect>) {
        if (state.phase != DictationPhase.Starting) return
        if (!event.granted) {
            state = DictationState(problem = DictationProblem.PermissionDenied(event.permanentlyDenied))
            return
        }
        session++
        effects += DictationEffect.Begin(session)
    }

    private fun heard(text: String, final: Boolean) {
        if (state.phase == DictationPhase.Idle) return
        silentSessions = 0
        if (final) {
            committed = join(committed, text)
            partial = ""
        } else {
            partial = text
        }
        state = state.copy(transcript = join(committed, partial))
    }

    private fun ended(event: DictationEvent.SessionEnded, effects: MutableList<DictationEffect>) {
        when {
            state.phase == DictationPhase.Finishing -> stop(effects, keepPartial = true)
            event.problem != null -> {
                stop(effects, keepPartial = true)
                state = state.copy(problem = event.problem)
            }
            else -> restartOrStop(event.silent, effects)
        }
    }

    private fun restartOrStop(silent: Boolean, effects: MutableList<DictationEffect>) {
        if (partial.isNotEmpty()) {
            committed = join(committed, partial)
            partial = ""
        }
        silentSessions = if (silent) silentSessions + 1 else 0
        if (silentSessions >= SILENT_SESSIONS_END_IT) return stop(effects, keepPartial = true)
        session++
        effects += DictationEffect.Begin(session)
    }

    private fun finish(effects: MutableList<DictationEffect>) {
        setPhase(DictationPhase.Finishing)
        effects += DictationEffect.StopCapture
        effects += DictationEffect.ArmGrace(GRACE_MS)
    }

    private fun cancel(effects: MutableList<DictationEffect>) {
        if (!state.active) return
        stop(effects, keepPartial = false)
    }

    private fun stop(effects: MutableList<DictationEffect>, keepPartial: Boolean) {
        effects += DictationEffect.DisarmGrace
        effects += DictationEffect.Cancel
        session++
        if (keepPartial && partial.isNotEmpty()) committed = join(committed, partial)
        partial = ""
        state = state.copy(phase = DictationPhase.Idle, transcript = committed)
    }

    private fun join(a: String, b: String): String = if (a.isEmpty()) b else if (b.isEmpty()) a else "$a $b"

    public companion object {
        /** How long the recognizer may take for its last words after the microphone is released. */
        public const val GRACE_MS: Long = 1_500

        private const val SILENT_SESSIONS_END_IT = 2
    }
}
