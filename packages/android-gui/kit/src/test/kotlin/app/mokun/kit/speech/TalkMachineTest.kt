package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class TalkMachineTest {
    private var ids = 0
    private val machine = TalkMachine { "msg-${++ids}" }
    private val speaker = TalkRoute(TalkRoute.Output.BuiltIn, inputBuiltIn = true)
    private val headset = TalkRoute(TalkRoute.Output.Wired, inputBuiltIn = true)
    private var clock = 0L

    /** The recognizer session the machine last asked for, as the driver would know it. */
    private var live = 0

    private fun send(event: TalkEvent): List<TalkEffect> = machine.handle(event).also { effects ->
        effects.filterIsInstance<TalkEffect.StartListening>().lastOrNull()?.let { live = it.session }
    }

    private fun start(route: TalkRoute = headset, works: Boolean = false): List<TalkEffect> = send(TalkEvent.Started(route, works))

    private fun say(text: String, final: Boolean = true, session: Int = live) =
        send(TalkEvent.Heard(session, text, final, clock.also { clock += 100 }))

    private fun handOver(text: String, session: Int = live): List<TalkEffect> {
        say(text, session = session)
        return send(TalkEvent.TimerFired(TalkTimer.Submit, clock))
    }

    private fun answer(vararg sentences: String, finished: Boolean = false, ask: Boolean = false) =
        send(TalkEvent.Answer(AnswerUpdate(sentences.toList(), finished), ask))

    private fun phase() = machine.state.phase

    @Test
    fun startsListeningOnAStartedEvent() {
        assertEquals(TalkPhase.Starting, phase())
        assertEquals(listOf(TalkEffect.StartListening(1)), start())
        assertEquals(TalkPhase.Listening, phase())
        assertTrue(machine.state.fullDuplex)
    }

    @Test
    fun anUtteranceIsHandedOnAfterTheDelayAndWaitsForTheAnswer() {
        start()
        val partial = say("what is the weather", final = false)
        assertTrue(TalkEffect.Arm(TalkTimer.Submit, 1800) in partial)
        assertEquals("what is the weather", machine.state.liveText)
        val final = say("what is the weather today")
        assertTrue(TalkEffect.Arm(TalkTimer.Submit, 700) in final)
        val effects = send(TalkEvent.TimerFired(TalkTimer.Submit, clock))
        assertTrue(TalkEffect.Send("what is the weather today", "msg-1") in effects)
        assertEquals(TalkPhase.Thinking, phase())
        assertEquals("what is the weather today", machine.state.lastUserText)
        assertEquals("", machine.state.liveText)
        assertTrue(effects.any { it is TalkEffect.StartListening && it.session == 3 })
    }

    @Test
    fun aLateResultOfTheHandedOnSessionIsNoSecondTurn() {
        start()
        handOver("what is the weather today")
        val late = say("what is the weather today", session = 1)
        assertEquals(emptyList(), late)
        assertEquals("", machine.state.liveText)
    }

    @Test
    fun aRepeatOfTheLastHandOverWithinTheWindowIsDropped() {
        start()
        handOver("remind me to call the bank")
        val again = handOver("call the bank")
        assertFalse(again.any { it is TalkEffect.Send })
    }

    @Test
    fun noiseIsDropped() {
        start()
        val effects = handOver("hm")
        assertFalse(effects.any { it is TalkEffect.Send })
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun theLevelEndsAnUtteranceBeforeTheRecognizerDoes() {
        start()
        say("tell me a long story", final = false)
        var t = 10_000L
        repeat(10) { send(TalkEvent.Level(0.05f, t)); t += 50 }
        repeat(10) { send(TalkEvent.Level(0.8f, t)); t += 50 }
        var sent = emptyList<TalkEffect>()
        repeat(16) { sent = sent + send(TalkEvent.Level(0.02f, t)); t += 50 }
        assertTrue(sent.any { it is TalkEffect.Send && it.text == "tell me a long story" })
    }

    @Test
    fun theAnswerIsSpokenSentenceBySentenceAndListeningResumesAfterIt() {
        start()
        handOver("what is the weather today")
        val first = answer("It is sunny.", "Take a hat.")
        assertEquals(listOf(TalkEffect.Speak(0, "It is sunny."), TalkEffect.Speak(1, "Take a hat.")), first.filterIsInstance<TalkEffect.Speak>())
        assertEquals(TalkPhase.Speaking, phase())
        send(TalkEvent.SentenceStarted(0))
        assertEquals(0, machine.state.speakingIndex)
        send(TalkEvent.SentenceDone(0))
        assertEquals(1, machine.state.heard)
        assertEquals(TalkPhase.Speaking, phase())
        send(TalkEvent.SentenceDone(1))
        assertEquals(TalkPhase.Thinking, phase())
        answer(finished = true)
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun anAnswerThatEndsWhileTheLastSentenceIsSpokenWaitsForIt() {
        start()
        handOver("what is the weather today")
        answer("Sunny.", finished = true)
        assertEquals(TalkPhase.Speaking, phase())
        send(TalkEvent.SentenceDone(0))
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun aRunWithNothingToSayEndsInListening() {
        start()
        handOver("do the thing for me")
        answer(finished = true)
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun withEchoCancellationSpeakingOverTheAnswerInterruptsIt() {
        start()
        handOver("what is the weather today")
        answer("It is sunny.", "Take a hat.")
        val effects = say("stop, I meant tomorrow", final = false)
        assertTrue(TalkEffect.StopSpeaking in effects)
        assertEquals(TalkPhase.Listening, phase())
        send(TalkEvent.SentenceDone(0))
        assertEquals(-1, machine.state.speakingIndex)
        answer("More talk.")
        assertFalse(machine.state.answer.contains("More talk."))
    }

    @Test
    fun withoutEchoCancellationTheMicrophoneIsClosedWhileSpeakingAndOpensAfterTheTail() {
        val start = start(speaker, works = false)
        assertEquals(listOf(TalkEffect.StartListening(1)), start)
        assertTrue(TalkNote.TapToInterrupt in machine.state.notes)
        assertFalse(machine.state.fullDuplex)
        handOver("what is the weather today")
        val spoken = answer("It is sunny.", finished = true)
        assertTrue(TalkEffect.StopListening in spoken || machine.state.phase == TalkPhase.Speaking)
        val done = send(TalkEvent.SentenceDone(0))
        assertTrue(TalkEffect.Arm(TalkTimer.EchoTail, 400) in done)
        assertFalse(done.any { it is TalkEffect.StartListening })
        val reopened = send(TalkEvent.TimerFired(TalkTimer.EchoTail, clock))
        assertTrue(reopened.any { it is TalkEffect.StartListening })
    }

    @Test
    fun aTapStopsTheVoiceWhereVoiceCannot() {
        start(speaker)
        handOver("what is the weather today")
        answer("It is sunny.", "Take a hat.")
        val effects = send(TalkEvent.Interrupt)
        assertTrue(machine.state.interrupted)
        assertTrue(TalkEffect.StopSpeaking in effects)
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun theVoiceHeardBackClosesTheMicrophoneForGood() {
        start(speaker, works = true)
        assertTrue(machine.state.fullDuplex)
        handOver("what is the weather today")
        answer("The sea is deep and wide.")
        send(TalkEvent.SentenceStarted(0))
        val effects = say("the sea is deep", final = false)
        assertTrue(TalkEffect.StopListening in effects)
        assertFalse(machine.state.fullDuplex)
        assertTrue(TalkNote.TapToInterrupt in machine.state.notes)
        assertEquals("", machine.state.liveText)
    }

    @Test
    fun muteClosesTheMicrophoneAndForgetsTheWords() {
        start()
        say("half a sentence", final = false)
        val muted = send(TalkEvent.ToggleMute)
        assertTrue(TalkEffect.StopListening in muted)
        assertTrue(machine.state.muted)
        assertEquals("", machine.state.liveText)
        val unmuted = send(TalkEvent.ToggleMute)
        assertTrue(unmuted.any { it is TalkEffect.StartListening })
    }

    @Test
    fun aCallPausesAndTheAnswerResumesWhereItWasHeard() {
        start()
        handOver("what is the weather today")
        answer("One.", "Two.", "Three.")
        send(TalkEvent.SentenceDone(0))
        val paused = send(TalkEvent.FocusLost(permanent = false))
        assertTrue(TalkEffect.StopSpeaking in paused)
        assertTrue(TalkEffect.StopListening in paused)
        assertEquals(TalkPhase.Paused, phase())
        assertEquals(PauseReason.Interrupted, machine.state.pause)
        val resumed = send(TalkEvent.FocusGained)
        assertEquals(listOf(TalkEffect.Speak(1, "Two."), TalkEffect.Speak(2, "Three.")), resumed.filterIsInstance<TalkEffect.Speak>())
        assertEquals(TalkPhase.Speaking, phase())
        assertEquals(null, machine.state.pause)
    }

    @Test
    fun whatArrivesWhilePausedIsKeptForTheResume() {
        start()
        handOver("what is the weather today")
        send(TalkEvent.FocusLost(false))
        assertEquals(emptyList(), answer("Late news.", finished = true).filterIsInstance<TalkEffect.Speak>())
        val resumed = send(TalkEvent.FocusGained)
        assertTrue(TalkEffect.Speak(0, "Late news.") in resumed)
    }

    @Test
    fun unpluggingWaitsForATapAndOnlyThenResumes() {
        start()
        send(TalkEvent.BecomingNoisy)
        assertEquals(PauseReason.RouteLost, machine.state.pause)
        assertEquals(emptyList(), send(TalkEvent.FocusGained))
        assertEquals(TalkPhase.Paused, phase())
        val resumed = send(TalkEvent.Resume)
        assertTrue(resumed.any { it is TalkEffect.StartListening })
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun losingTheAudioForGoodFails() {
        start()
        val effects = send(TalkEvent.FocusLost(permanent = true))
        assertEquals(TalkPhase.Failed, phase())
        assertEquals(TalkFailure.AudioTaken, machine.state.failure)
        assertTrue(TalkEffect.Close in effects)
    }

    @Test
    fun aRouteChangeRebuildsTheListeningAndTheEchoDecision() {
        start(speaker, works = true)
        assertTrue(machine.state.fullDuplex)
        val effects = send(TalkEvent.RouteChanged(TalkRoute(TalkRoute.Output.Bluetooth, inputBuiltIn = false), cancellerWorks = false))
        assertTrue(TalkEffect.StopListening in effects)
        assertTrue(effects.any { it is TalkEffect.StartListening })
        assertTrue(machine.state.fullDuplex)
        send(TalkEvent.RouteChanged(TalkRoute(TalkRoute.Output.Other, inputBuiltIn = true), cancellerWorks = true))
        assertFalse(machine.state.fullDuplex)
    }

    @Test
    fun aSendThatFailedShowsANoteAndGoesBackToListening() {
        start()
        handOver("what is the weather today")
        send(TalkEvent.Sent(accepted = false))
        assertEquals(TalkPhase.Listening, phase())
        assertTrue(TalkNote.SendFailed in machine.state.notes)
        handOver("what is the weather tomorrow")
        assertFalse(TalkNote.SendFailed in machine.state.notes)
    }

    @Test
    fun theRecognizerRestartsAfterEachUtteranceAndGivesUpAfterRepeatedFailures() {
        start()
        val next = send(TalkEvent.ListeningEnded(live))
        assertTrue(next.any { it is TalkEffect.StartListening && it.session == 2 })
        var last = emptyList<TalkEffect>()
        for (i in 0 until 5) {
            if (machine.state.isOver) break
            last = send(TalkEvent.ListeningEnded(live, error = true))
            send(TalkEvent.TimerFired(TalkTimer.RestartListening, clock))
        }
        assertEquals(TalkPhase.Failed, phase())
        assertEquals(TalkFailure.RecognizerFailed, machine.state.failure)
        assertTrue(TalkEffect.Close in last)
    }

    @Test
    fun aQuietRoomRestartsAfterAPauseAndNeverFails() {
        start()
        repeat(12) {
            val ended = send(TalkEvent.ListeningEnded(live, silent = true))
            assertTrue(TalkEffect.Arm(TalkTimer.RestartListening, 400) in ended)
            assertTrue(send(TalkEvent.TimerFired(TalkTimer.RestartListening, clock)).any { it is TalkEffect.StartListening })
        }
        assertEquals(TalkPhase.Listening, phase())
    }

    @Test
    fun aFatalRecognizerEndFails() {
        start()
        send(TalkEvent.ListeningEnded(1, error = true, fatal = true))
        assertEquals(TalkFailure.RecognizerUnavailable, machine.state.failure)
    }

    @Test
    fun theAskFlagFollowsTheChat() {
        start()
        handOver("what is the weather today")
        answer(ask = true)
        assertTrue(machine.state.awaitingAsk)
        answer(ask = false)
        assertFalse(machine.state.awaitingAsk)
    }

    @Test
    fun endClosesEverythingOnceAndNothingStartsAfterIt() {
        start()
        val effects = send(TalkEvent.End)
        assertEquals(TalkPhase.Ended, phase())
        assertTrue(TalkEffect.Close in effects)
        assertTrue(TalkEffect.StopListening in effects)
        assertEquals(emptyList(), send(TalkEvent.Heard(2, "hello there", true, 1)))
        assertEquals(emptyList(), send(TalkEvent.End))
    }

    @Test
    fun permissionOrRecognizerFailuresBeforeStartEndTheSession() {
        val effects = send(TalkEvent.Failed(TalkFailure.MicrophoneDenied))
        assertEquals(TalkPhase.Failed, phase())
        assertTrue(TalkEffect.Close in effects)
        assertFalse(effects.any { it is TalkEffect.StartListening })
    }
}
