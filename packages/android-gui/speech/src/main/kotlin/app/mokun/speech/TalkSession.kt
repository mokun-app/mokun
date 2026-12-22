package app.mokun.speech

import app.mokun.kit.speech.AnswerSnapshot
import app.mokun.kit.speech.AnswerTracker
import app.mokun.kit.speech.TalkEffect
import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkFailure
import app.mokun.kit.speech.TalkMachine
import app.mokun.kit.speech.TalkPhase
import app.mokun.kit.speech.TalkState
import app.mokun.kit.speech.TalkTimer
import java.util.UUID
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/** The chat a conversation talks to. */
public interface TalkHost {
    /** Hands the person's words to the chat; true when the chat took them. */
    public suspend fun send(text: String, clientMessageId: String): Boolean

    /** The chat as the state stream shows it. */
    public val snapshots: StateFlow<AnswerSnapshot>
}

/**
 * Talk mode on a phone: runs [TalkMachine] against the recognizer, the voice, the audio environment and the
 * chat. Everything happens on [scope]'s (main) dispatcher; the machine decides, this class only does what
 * its effects say and feeds back what happened.
 */
public class TalkSession(
    private val scope: CoroutineScope,
    private val listening: ListeningEngine,
    private val voice: VoiceEngine,
    private val audio: AudioEnvironment,
    private val host: TalkHost,
    private val languageTag: String,
    private val clock: () -> Long,
    /** The platform has an echo canceller and the recognizer can read from the app's tap; the machine tests that it works. */
    private val cancellerAvailable: Boolean,
    newId: () -> String = { UUID.randomUUID().toString() },
) {
    private val machine = TalkMachine(newId)
    private val _state = MutableStateFlow(machine.state)
    private var microphoneLevel = 0f
    private val timers = mutableMapOf<TalkTimer, Job>()
    private val queue = ArrayDeque<TalkEvent>()
    private var draining = false

    /** What the machine last heard of the echo canceller. */
    private var cancellerTold = false
    private var voiceRun = 0
    private var answerJob: Job? = null
    private var started = false

    public val state: StateFlow<TalkState> = _state

    /** What the being moves to, 0..1: the answer's voice while it speaks (null when that voice cannot tell), else the microphone. */
    public val level: Float? get() = if (_state.value.phase == TalkPhase.Speaking) voice.level else microphoneLevel

    public fun start() {
        if (started) return
        started = true
        listening.onEvent = ::listeningEvent
        voice.sink = voiceSink
        audio.onEvent = { event ->
            if (event is TalkEvent.RouteChanged) cancellerTold = event.cancellerWorks
            dispatch(event)
        }
        cancellerTold = cancellerAvailable && listening.supportsOwnTap
        when {
            !listening.isAvailable() -> dispatch(TalkEvent.Failed(TalkFailure.RecognizerUnavailable))
            !audio.acquire() -> dispatch(TalkEvent.Failed(TalkFailure.AudioTaken))
            else -> dispatch(TalkEvent.Started(audio.currentRoute(), cancellerTold))
        }
    }

    public fun dispatch(event: TalkEvent) {
        queue.addLast(event)
        if (draining) return
        draining = true
        try {
            while (queue.isNotEmpty()) {
                val next = queue.removeFirst()
                val effects = machine.handle(next)
                _state.value = machine.state
                effects.forEach(::perform)
            }
        } finally {
            draining = false
        }
    }

    private fun perform(effect: TalkEffect) {
        when (effect) {
            is TalkEffect.StartListening -> listening.start(ListeningRequest(effect.session, languageTag, ownTap = cancellerAvailable))
            TalkEffect.StopListening -> listening.cancel()
            is TalkEffect.Speak -> voice.speak(voiceRun, effect.index, listOf(effect.text), languageTag)
            TalkEffect.StopSpeaking -> {
                voiceRun++
                voice.stop()
            }
            is TalkEffect.Send -> send(effect)
            is TalkEffect.Arm -> arm(effect.timer, effect.delayMs)
            is TalkEffect.Disarm -> timers.remove(effect.timer)?.cancel()
            TalkEffect.Close -> close()
        }
    }

    private fun arm(timer: TalkTimer, delayMs: Long) {
        timers.remove(timer)?.cancel()
        timers[timer] = scope.launch {
            delay(delayMs)
            timers.remove(timer)
            dispatch(TalkEvent.TimerFired(timer, clock()))
        }
    }

    private fun send(effect: TalkEffect.Send) {
        val tracker = AnswerTracker(host.snapshots.value, languageTag)
        answerJob?.cancel()
        answerJob = scope.launch {
            host.snapshots.collect { snapshot ->
                val update = tracker.observe(snapshot)
                dispatch(TalkEvent.Answer(update, snapshot.awaitingAsk))
                if (update.finished) answerJob?.cancel()
            }
        }
        scope.launch { dispatch(TalkEvent.Sent(host.send(effect.text, effect.clientMessageId))) }
    }

    private fun close() {
        timers.values.forEach { it.cancel() }
        timers.clear()
        answerJob?.cancel()
        listening.release()
        voice.shutdown()
        audio.release()
        microphoneLevel = 0f
    }

    /** The microphone is open now, so the canceller is a fact; a different one than told changes who may interrupt. */
    private fun tellCanceller() {
        val works = cancellerAvailable && listening.supportsOwnTap && listening.cancellerOn
        if (works == cancellerTold) return
        cancellerTold = works
        dispatch(TalkEvent.RouteChanged(audio.currentRoute(), works))
    }

    private fun listeningEvent(session: Int, event: ListeningEvent) {
        when (event) {
            ListeningEvent.Ready -> tellCanceller()
            is ListeningEvent.Partial -> dispatch(TalkEvent.Heard(session, event.text, isFinal = false, atMs = clock()))
            is ListeningEvent.Final -> dispatch(TalkEvent.Heard(session, event.text, isFinal = true, atMs = clock()))
            is ListeningEvent.Level -> {
                microphoneLevel = event.value
                dispatch(TalkEvent.Level(event.value, clock()))
            }
            is ListeningEvent.Ended -> dispatch(ended(session, event.reason))
        }
    }

    private fun ended(session: Int, reason: ListeningEnd): TalkEvent = when (reason) {
        ListeningEnd.Normal -> TalkEvent.ListeningEnded(session)
        ListeningEnd.NoSpeech -> TalkEvent.ListeningEnded(session, silent = true)
        ListeningEnd.Busy, ListeningEnd.Other -> TalkEvent.ListeningEnded(session, error = true)
        ListeningEnd.NoMicrophone -> TalkEvent.Failed(TalkFailure.NoMicrophone)
        ListeningEnd.PermissionDenied -> TalkEvent.Failed(TalkFailure.MicrophoneDenied)
        ListeningEnd.LanguageMissing, ListeningEnd.Unavailable -> TalkEvent.ListeningEnded(session, error = true, fatal = true)
    }

    private val voiceSink = object : VoiceSink {
        override fun started(run: Int, index: Int) {
            if (run == voiceRun) dispatch(TalkEvent.SentenceStarted(index))
        }

        override fun done(run: Int, index: Int) {
            if (run == voiceRun) dispatch(TalkEvent.SentenceDone(index))
        }

        override fun failed(run: Int, problem: VoiceProblem) {
            if (run == voiceRun) dispatch(TalkEvent.SpeakingFailed)
        }
    }
}
