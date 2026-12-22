package app.mokun.speech

import app.mokun.kit.merge.RecognizerLocale
import app.mokun.kit.speech.DictationEffect
import app.mokun.kit.speech.DictationEvent
import app.mokun.kit.speech.DictationMachine
import app.mokun.kit.speech.DictationProblem
import app.mokun.kit.speech.DictationState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/** What asking for the microphone came to. */
public data class PermissionOutcome(
    val granted: Boolean,
    val permanentlyDenied: Boolean = false,
    /** The person left the app's own question: nothing was refused, so nothing is reported. */
    val cancelled: Boolean = false,
)

/**
 * Dictation into the composer: runs [DictationMachine] against an on-device recognizer. [state] carries the
 * cumulative transcript; the composer merges it into its text (`DictationMerge`). Calls and callbacks run on
 * [scope]'s (main) dispatcher.
 */
public class DictationSession(
    private val scope: CoroutineScope,
    private val engine: ListeningEngine,
    /** The person's preferred languages in order (the app's language first). */
    private val preferredLanguages: () -> List<String>,
    private val requestPermission: suspend () -> PermissionOutcome,
) {
    private val machine = DictationMachine()
    private val _state = MutableStateFlow(machine.state)
    private val queue = ArrayDeque<DictationEvent>()
    private var draining = false
    private var grace: Job? = null
    private var language: String? = null

    public val state: StateFlow<DictationState> = _state

    /** Whether the device can dictate at all; false: do not draw the control. */
    public fun isAvailable(): Boolean = engine.isAvailable()

    init {
        engine.onEvent = ::engineEvent
    }

    /** A tap on the microphone: start, or stop and keep the words. */
    public fun toggle(): Unit = dispatch(DictationEvent.Toggle)

    /** Ends at once; words the recognizer had not finished are dropped. */
    public fun cancel(): Unit = dispatch(DictationEvent.Cancel)

    /** A call came in or the app left the screen. */
    public fun interrupted(): Unit = dispatch(DictationEvent.Interrupted)

    /** Asks the system to download the pack the last problem named. */
    public fun downloadMissingLanguage(): Boolean {
        val problem = state.value.problem as? DictationProblem.LanguageMissing ?: return false
        return engine.downloadLanguage(problem.languageTag)
    }

    public fun release() {
        grace?.cancel()
        engine.release()
    }

    private fun dispatch(event: DictationEvent) {
        queue.addLast(event)
        if (draining) return
        draining = true
        try {
            while (queue.isNotEmpty()) {
                val effects = machine.handle(queue.removeFirst())
                _state.value = machine.state
                effects.forEach(::perform)
            }
        } finally {
            draining = false
        }
    }

    private fun perform(effect: DictationEffect) {
        when (effect) {
            DictationEffect.EnsurePermission -> scope.launch {
                val outcome = requestPermission()
                dispatch(if (outcome.cancelled) DictationEvent.Cancel else DictationEvent.Permission(outcome.granted, outcome.permanentlyDenied))
            }
            is DictationEffect.Begin -> scope.launch { begin(effect.session) }
            DictationEffect.StopCapture -> engine.stopCapture()
            DictationEffect.Cancel -> engine.cancel()
            is DictationEffect.ArmGrace -> {
                grace?.cancel()
                grace = scope.launch {
                    delay(effect.ms)
                    dispatch(DictationEvent.GraceElapsed)
                }
            }
            DictationEffect.DisarmGrace -> grace?.cancel()
        }
    }

    private suspend fun begin(session: Int) {
        val tag = language ?: chooseLanguage()
        if (tag == null) {
            val wanted = preferredLanguages().firstOrNull() ?: "en"
            return dispatch(DictationEvent.SessionEnded(session, DictationProblem.LanguageMissing(wanted)))
        }
        language = tag
        engine.start(ListeningRequest(session, tag))
    }

    /** The first preferred language whose pack is installed; without a way to ask, the first preferred one. */
    private suspend fun chooseLanguage(): String? {
        val preferred = preferredLanguages()
        val installed = engine.installedLanguages() ?: return preferred.firstOrNull() ?: "en"
        return RecognizerLocale.pick(preferred, installed)
    }

    private fun engineEvent(session: Int, event: ListeningEvent) {
        when (event) {
            ListeningEvent.Ready -> dispatch(DictationEvent.Ready(session))
            is ListeningEvent.Partial -> dispatch(DictationEvent.Partial(session, event.text))
            is ListeningEvent.Final -> dispatch(DictationEvent.Final(session, event.text))
            is ListeningEvent.Level -> Unit
            is ListeningEvent.Ended -> dispatch(ended(session, event.reason))
        }
    }

    private fun ended(session: Int, reason: ListeningEnd): DictationEvent = when (reason) {
        ListeningEnd.Normal -> DictationEvent.SessionEnded(session)
        ListeningEnd.NoSpeech -> DictationEvent.SessionEnded(session, silent = true)
        ListeningEnd.Busy, ListeningEnd.Other -> DictationEvent.SessionEnded(session, DictationProblem.Failed)
        ListeningEnd.NoMicrophone -> DictationEvent.SessionEnded(session, DictationProblem.NoMicrophone)
        ListeningEnd.PermissionDenied -> DictationEvent.SessionEnded(session, DictationProblem.PermissionDenied(permanently = false))
        ListeningEnd.LanguageMissing ->
            DictationEvent.SessionEnded(session, DictationProblem.LanguageMissing(language ?: preferredLanguages().firstOrNull() ?: "en"))
        ListeningEnd.Unavailable -> DictationEvent.SessionEnded(session, DictationProblem.NoOnDeviceRecognizer)
    }
}
