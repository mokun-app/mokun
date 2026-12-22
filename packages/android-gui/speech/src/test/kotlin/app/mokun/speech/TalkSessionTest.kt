package app.mokun.speech

import app.mokun.kit.speech.AnswerMessage
import app.mokun.kit.speech.AnswerSnapshot
import app.mokun.kit.speech.TalkEvent
import app.mokun.kit.speech.TalkFailure
import app.mokun.kit.speech.TalkNote
import app.mokun.kit.speech.TalkPhase
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class TalkSessionTest {
    private val listening = FakeListening()
    private val voice = FakeVoice()
    private val audio = FakeAudio()
    private val host = FakeHost()
    private var ids = 0

    private fun TestScope.session(canceller: Boolean = false) = TalkSession(
        scope = backgroundScope, listening = listening, voice = voice, audio = audio, host = host, languageTag = "en-US",
        clock = { testScheduler.currentTime }, cancellerAvailable = canceller, newId = { "id-${++ids}" },
    )

    private fun snapshot(generating: Boolean, stream: String? = null, vararg rows: String) =
        AnswerSnapshot(generating, stream, rows.mapIndexed { i, text -> AnswerMessage("a$i", text) })

    @Test
    fun startsListeningOnTheAcquiredAudio() = runTest {
        val s = session()
        s.start()
        assertTrue(audio.acquired)
        assertEquals(1, listening.started.single().session)
        assertEquals(TalkPhase.Listening, s.state.value.phase)
    }

    @Test
    fun aWholeTurnFromWordsToTheSpokenAnswerAndBackToListening() = runTest {
        val s = session()
        s.start()
        listening.emit(1, ListeningEvent.Final("what is the weather today"))
        advanceTimeBy(699)
        assertTrue(host.sent.isEmpty())
        advanceTimeBy(2)
        runCurrent()
        assertEquals(listOf("what is the weather today" to "id-1"), host.sent)
        assertEquals(TalkPhase.Thinking, s.state.value.phase)

        host.show(snapshot(true, "It is sunny. Take a"))
        runCurrent()
        assertEquals(listOf("It is sunny."), voice.said.flatMap { it.sentences })
        assertEquals(TalkPhase.Speaking, s.state.value.phase)
        val run = voice.said.single().run
        voice.sink!!.started(run, 0)
        assertEquals(0, s.state.value.speakingIndex)
        voice.sink!!.done(run, 0)
        host.show(snapshot(false, null, "It is sunny. Take a hat."))
        runCurrent()
        assertEquals(listOf("It is sunny.", "Take a hat."), voice.said.flatMap { it.sentences })
        voice.sink!!.done(run, 1)
        assertEquals(TalkPhase.Listening, s.state.value.phase)
        assertEquals(2, s.state.value.heard)
    }

    @Test
    fun aVoiceCallbackOfAStoppedRunIsIgnored() = runTest {
        val s = session()
        s.start()
        listening.emit(1, ListeningEvent.Final("what is the weather today"))
        advanceTimeBy(800)
        host.show(snapshot(true, "One. Two. Thr"))
        runCurrent()
        val oldRun = voice.said.first().run
        s.dispatch(TalkEvent.FocusLost(permanent = false))
        voice.sink!!.done(oldRun, 0)
        assertEquals(0, s.state.value.heard)
        assertEquals(TalkPhase.Paused, s.state.value.phase)
    }

    @Test
    fun aSendTheChatRefusedShowsANote() = runTest {
        host.accept = false
        val s = session()
        s.start()
        listening.emit(1, ListeningEvent.Final("what is the weather today"))
        advanceTimeBy(800)
        runCurrent()
        assertTrue(TalkNote.SendFailed in s.state.value.notes)
        assertEquals(TalkPhase.Listening, s.state.value.phase)
    }

    @Test
    fun withoutARecognizerOnTheDeviceItFailsAtOnceAndTakesNoAudio() = runTest {
        listening.available = false
        val s = session()
        s.start()
        assertEquals(TalkFailure.RecognizerUnavailable, s.state.value.failure)
        assertFalse(audio.acquired)
        assertTrue(listening.released)
    }

    @Test
    fun aRefusedAudioFocusFails() = runTest {
        audio.grant = false
        val s = session()
        s.start()
        assertEquals(TalkFailure.AudioTaken, s.state.value.failure)
    }

    @Test
    fun theAudioEnvironmentPausesAndResumes() = runTest {
        val s = session()
        s.start()
        audio.onEvent(TalkEvent.FocusLost(permanent = false))
        assertEquals(TalkPhase.Paused, s.state.value.phase)
        audio.onEvent(TalkEvent.FocusGained)
        assertEquals(TalkPhase.Listening, s.state.value.phase)
        assertEquals(3, listening.started.last().session)
    }

    @Test
    fun endingReleasesTheRecognizerTheVoiceAndTheAudio() = runTest {
        val s = session()
        s.start()
        s.dispatch(TalkEvent.End)
        assertEquals(TalkPhase.Ended, s.state.value.phase)
        assertTrue(listening.released)
        assertTrue(audio.released)
        assertEquals(1, voice.shutdowns)
    }

    @Test
    fun theRecognizerGivingUpEndsTheConversation() = runTest {
        val s = session()
        s.start()
        listening.emit(1, ListeningEvent.Ended(ListeningEnd.Unavailable))
        assertEquals(TalkFailure.RecognizerUnavailable, s.state.value.failure)
        assertTrue(audio.released)
    }

    @Test
    fun aCancellerOnAnOwnTapRecognizerAllowsInterruptingByVoice() = runTest {
        val s = session(canceller = true)
        audio.route = app.mokun.kit.speech.TalkRoute(app.mokun.kit.speech.TalkRoute.Output.BuiltIn, inputBuiltIn = true)
        s.start()
        assertTrue(s.state.value.fullDuplex)
        assertTrue(listening.started.single().ownTap)
        assertFalse(TalkNote.TapToInterrupt in s.state.value.notes)
    }

    @Test
    fun theOpenMicrophoneCorrectsWhatWasToldOfTheCanceller() = runTest {
        val s = session(canceller = true)
        audio.route = app.mokun.kit.speech.TalkRoute(app.mokun.kit.speech.TalkRoute.Output.BuiltIn, inputBuiltIn = true)
        s.start()
        listening.cancellerOn = false
        listening.emit(listening.started.last().session, ListeningEvent.Ready)
        assertFalse(s.state.value.fullDuplex)
        val begun = listening.started.size
        listening.emit(listening.started.last().session, ListeningEvent.Ready)
        assertEquals(begun, listening.started.size)
    }
}
