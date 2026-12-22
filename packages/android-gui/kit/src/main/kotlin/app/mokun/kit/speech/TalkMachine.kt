package app.mokun.kit.speech

/**
 * The turn-taking of talk mode as one machine with no clock, no audio and no chat in it: the platform
 * feeds it events (what the recognizer heard, which sentence the voice finished, that a call came in,
 * which timer fired) and does what its effects say. Every transition is a unit test.
 *
 * One utterance per recognizer session: a hand-over starts a new session number, so a late result of
 * the old one is dropped instead of becoming a second turn.
 */
public class TalkMachine(private val newId: () -> String) {
    public var state: TalkState = TalkState()
        private set

    private var route: TalkRoute? = null
    private var cancellerWorks = false
    private var session = 0
    private var listening = false
    private var finalized = ""
    private var partial = ""
    private var now = 0L
    private var echoTailOpen = true
    private var answerFinished = true
    private var dropAnswer = false
    private var bargedIn = false
    private var failures = 0
    private var lastHandOver: Pair<String, Long>? = null
    private val detector = UtteranceEndDetector()

    public fun handle(event: TalkEvent): List<TalkEffect> {
        val effects = mutableListOf<TalkEffect>()
        if (state.isOver && event !is TalkEvent.End) return effects
        when (event) {
            is TalkEvent.Started -> started(event, effects)
            is TalkEvent.Failed -> fail(event.reason, effects)
            is TalkEvent.Heard -> heard(event, effects)
            is TalkEvent.ListeningEnded -> listeningEnded(event, effects)
            is TalkEvent.Level -> level(event, effects)
            is TalkEvent.TimerFired -> timer(event, effects)
            is TalkEvent.Sent -> sent(event.accepted)
            is TalkEvent.Answer -> answer(event, effects)
            is TalkEvent.SentenceStarted -> sentenceStarted(event.index)
            is TalkEvent.SentenceDone -> sentenceDone(event.index, effects)
            TalkEvent.SpeakingFailed -> fail(TalkFailure.VoiceUnavailable, effects)
            is TalkEvent.FocusLost -> if (event.permanent) fail(TalkFailure.AudioTaken, effects) else pause(PauseReason.Interrupted, effects)
            TalkEvent.FocusGained -> if (state.pause == PauseReason.Interrupted) resume(effects)
            TalkEvent.BecomingNoisy -> pause(PauseReason.RouteLost, effects)
            is TalkEvent.RouteChanged -> routeChanged(event, effects)
            TalkEvent.ToggleMute -> toggleMute(effects)
            TalkEvent.Interrupt -> interrupt(effects)
            TalkEvent.Resume -> resume(effects)
            TalkEvent.End -> end(effects)
        }
        return effects
    }

    private fun update(change: TalkState.() -> TalkState) {
        state = state.change()
    }

    private val liveText: String get() = joined(finalized, partial)

    private fun joined(a: String, b: String): String = if (a.isEmpty()) b else if (b.isEmpty()) a else "$a $b"

    private fun started(event: TalkEvent.Started, effects: MutableList<TalkEffect>) {
        route = event.route
        cancellerWorks = event.cancellerWorks
        update { copy(phase = TalkPhase.Listening) }
        applyRoute(effects)
        sync(effects)
    }

    private fun applyRoute(effects: MutableList<TalkEffect>) {
        val current = route ?: return
        val full = TalkAudioPlan.listensWhilePlaying(current, cancellerWorks)
        val notes = if (full) state.notes - TalkNote.TapToInterrupt else state.notes + TalkNote.TapToInterrupt
        update { copy(fullDuplex = full, notes = notes) }
        if (!full && state.phase == TalkPhase.Speaking) sync(effects)
    }

    /** Whether the microphone should be open now. */
    private fun wantsListening(): Boolean {
        val phase = state.phase
        if (state.muted || !echoTailOpen) return false
        return when (phase) {
            TalkPhase.Listening, TalkPhase.Thinking -> true
            TalkPhase.Speaking -> state.fullDuplex
            else -> false
        }
    }

    private fun sync(effects: MutableList<TalkEffect>) {
        val want = wantsListening()
        if (want && !listening) {
            session++
            listening = true
            effects += TalkEffect.StartListening(session)
        } else if (!want) {
            stopListening(effects)
        }
    }

    /** A stopped session's number is retired, so a result it still reports is dropped. */
    private fun stopListening(effects: MutableList<TalkEffect>) {
        if (!listening) return
        listening = false
        session++
        effects += TalkEffect.StopListening
    }

    private fun setPhase(next: TalkPhase, effects: MutableList<TalkEffect>) {
        val leavingSpeech = state.phase == TalkPhase.Speaking && next != TalkPhase.Speaking
        update { copy(phase = next) }
        if (leavingSpeech && !state.fullDuplex && state.phase != TalkPhase.Paused) {
            echoTailOpen = false
            effects += TalkEffect.Arm(TalkTimer.EchoTail, TalkTurnPolicy.ECHO_TAIL_MS)
        } else if (next == TalkPhase.Speaking) {
            echoTailOpen = true
            effects += TalkEffect.Disarm(TalkTimer.EchoTail)
        }
        sync(effects)
    }

    private fun heard(event: TalkEvent.Heard, effects: MutableList<TalkEffect>) {
        val phase = state.phase
        if (event.session != session || state.muted || phase == TalkPhase.Starting || phase == TalkPhase.Paused) return
        now = event.atMs
        val spoken = state.answer.getOrNull(state.speakingIndex)
        if (phase == TalkPhase.Speaking && state.fullDuplex && spoken != null && TalkRepeatGuard.isOwnVoice(event.text, spoken)) {
            cancellerWorks = false
            applyRoute(effects)
            return
        }
        failures = 0
        if (event.isFinal) {
            finalized = joined(finalized, event.text)
            partial = ""
        } else {
            partial = event.text
        }
        val heard = joined(finalized, partial)
        update { copy(liveText = heard) }
        if (phase == TalkPhase.Speaking && !bargedIn && TalkTurnPolicy.isBargeIn(liveText, true, event.isFinal, state.fullDuplex)) {
            bargedIn = true
            stopAnswer(effects)
        }
        effects += TalkEffect.Arm(TalkTimer.Submit, TalkTurnPolicy.submitDelayMs(event.isFinal))
    }

    /** The voice stops here and what is left of the answer is dropped. */
    private fun stopAnswer(effects: MutableList<TalkEffect>) {
        effects += TalkEffect.StopSpeaking
        dropAnswer = true
        update { copy(speakingIndex = -1, heard = answer.size, interrupted = true) }
        setPhase(TalkPhase.Listening, effects)
    }

    private fun level(event: TalkEvent.Level, effects: MutableList<TalkEffect>) {
        if (!listening || state.muted) return detector.reset()
        now = event.atMs
        detector.ingest(event.value, event.atMs)
        if (detector.isUtteranceOver && liveText.isNotBlank()) handOver(effects)
    }

    private fun timer(event: TalkEvent.TimerFired, effects: MutableList<TalkEffect>) {
        now = event.atMs
        when (event.timer) {
            TalkTimer.Submit -> handOver(effects)
            TalkTimer.EchoTail -> {
                echoTailOpen = true
                sync(effects)
            }
            TalkTimer.RestartListening -> sync(effects)
        }
    }

    private fun handOver(effects: MutableList<TalkEffect>) {
        effects += TalkEffect.Disarm(TalkTimer.Submit)
        val text = liveText.trim()
        if (text.isEmpty() || state.phase == TalkPhase.Paused) return
        val verdict = TalkTurnPolicy.verdict(
            text, speaking = state.phase == TalkPhase.Speaking,
            afterQuestion = TalkTurnPolicy.endsWithQuestion(state.answer.lastOrNull()), bargedIn = bargedIn,
        )
        finalized = ""
        partial = ""
        bargedIn = false
        detector.reset()
        update { copy(liveText = "") }
        // A new session number: whatever the old session still reports is not a new turn.
        stopListening(effects)
        val repeat = lastHandOver?.let { TalkRepeatGuard.isEcho(text, it.first, now - it.second) } == true
        if (verdict == TalkTurnPolicy.Verdict.Submit && !repeat) {
            lastHandOver = text to now
            if (state.phase == TalkPhase.Speaking) effects += TalkEffect.StopSpeaking
            answerFinished = false
            dropAnswer = false
            update { copy(lastUserText = text, answer = emptyList(), heard = 0, speakingIndex = -1, interrupted = false, notes = notes - TalkNote.SendFailed) }
            effects += TalkEffect.Send(text, newId())
            setPhase(TalkPhase.Thinking, effects)
        }
        sync(effects)
    }

    private fun sent(accepted: Boolean) {
        if (accepted) return update { copy(notes = notes - TalkNote.SendFailed) }
        answerFinished = true
        update { copy(notes = notes + TalkNote.SendFailed, phase = if (phase == TalkPhase.Thinking) TalkPhase.Listening else phase) }
    }

    private fun answer(event: TalkEvent.Answer, effects: MutableList<TalkEffect>) {
        update { copy(awaitingAsk = event.awaitingAsk) }
        if (dropAnswer) {
            if (event.update.finished) answerFinished = true
            return
        }
        val phase = state.phase
        for (sentence in event.update.sentences) {
            val index = state.answer.size
            update { copy(answer = answer + sentence) }
            if (phase != TalkPhase.Paused) effects += TalkEffect.Speak(index, sentence)
        }
        if (event.update.sentences.isNotEmpty() && phase == TalkPhase.Thinking) setPhase(TalkPhase.Speaking, effects)
        if (event.update.finished) {
            answerFinished = true
            if (state.heard >= state.answer.size && (phase == TalkPhase.Thinking || phase == TalkPhase.Speaking)) {
                setPhase(TalkPhase.Listening, effects)
            }
        }
    }

    private fun sentenceStarted(index: Int) {
        if (dropAnswer || index >= state.answer.size) return
        update { copy(speakingIndex = index) }
    }

    private fun sentenceDone(index: Int, effects: MutableList<TalkEffect>) {
        if (dropAnswer) return
        update { copy(heard = maxOf(heard, index + 1), speakingIndex = if (speakingIndex == index) -1 else speakingIndex) }
        if (state.heard >= state.answer.size && state.phase == TalkPhase.Speaking) {
            setPhase(if (answerFinished) TalkPhase.Listening else TalkPhase.Thinking, effects)
        }
    }

    private fun listeningEnded(event: TalkEvent.ListeningEnded, effects: MutableList<TalkEffect>) {
        if (event.session != session || !listening) return
        listening = false
        if (event.fatal) return fail(TalkFailure.RecognizerUnavailable, effects)
        if (event.error) {
            failures++
            if (failures >= MAX_FAILURES_IN_A_ROW) return fail(TalkFailure.RecognizerFailed, effects)
        } else if (partial.isNotEmpty()) {
            finalized = joined(finalized, partial)
            partial = ""
        }
        when {
            event.error -> effects += TalkEffect.Arm(TalkTimer.RestartListening, RESTART_PAUSE_MS * failures)
            event.silent -> effects += TalkEffect.Arm(TalkTimer.RestartListening, RESTART_PAUSE_MS)
            else -> sync(effects)
        }
    }

    private fun pause(reason: PauseReason, effects: MutableList<TalkEffect>) {
        if (state.phase == TalkPhase.Paused || state.phase == TalkPhase.Starting) return
        effects += TalkEffect.StopSpeaking
        effects += TalkEffect.Disarm(TalkTimer.Submit)
        stopListening(effects)
        finalized = ""
        partial = ""
        detector.reset()
        update { copy(phase = TalkPhase.Paused, pause = reason, liveText = "", speakingIndex = -1) }
    }

    private fun resume(effects: MutableList<TalkEffect>) {
        if (state.phase != TalkPhase.Paused) return
        val rest = state.answer.drop(state.heard)
        val next = when {
            rest.isNotEmpty() -> TalkPhase.Speaking
            !answerFinished -> TalkPhase.Thinking
            else -> TalkPhase.Listening
        }
        update { copy(pause = null) }
        echoTailOpen = true
        rest.forEachIndexed { i, text -> effects += TalkEffect.Speak(state.heard + i, text) }
        setPhase(next, effects)
    }

    private fun routeChanged(event: TalkEvent.RouteChanged, effects: MutableList<TalkEffect>) {
        route = event.route
        cancellerWorks = event.cancellerWorks
        applyRoute(effects)
        if (listening) {
            stopListening(effects)
            sync(effects)
        }
    }

    private fun toggleMute(effects: MutableList<TalkEffect>) {
        val muted = !state.muted
        update { copy(muted = muted) }
        if (muted) {
            finalized = ""
            partial = ""
            detector.reset()
            update { copy(liveText = "") }
            effects += TalkEffect.Disarm(TalkTimer.Submit)
        }
        sync(effects)
    }

    private fun interrupt(effects: MutableList<TalkEffect>) {
        if (state.phase == TalkPhase.Speaking) stopAnswer(effects)
    }

    private fun end(effects: MutableList<TalkEffect>) {
        if (state.isOver) return
        close(effects)
        update { copy(phase = TalkPhase.Ended, liveText = "", speakingIndex = -1) }
    }

    private fun fail(reason: TalkFailure, effects: MutableList<TalkEffect>) {
        close(effects)
        update { copy(phase = TalkPhase.Failed, failure = reason, liveText = "", speakingIndex = -1) }
    }

    private fun close(effects: MutableList<TalkEffect>) {
        stopListening(effects)
        effects += TalkEffect.StopSpeaking
        TalkTimer.entries.forEach { effects += TalkEffect.Disarm(it) }
        effects += TalkEffect.Close
    }

    private companion object {
        const val MAX_FAILURES_IN_A_ROW = 5
        const val RESTART_PAUSE_MS = 400L
    }
}
