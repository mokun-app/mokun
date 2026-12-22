package app.mokun.speech

import app.mokun.kit.speech.DictationPhase
import app.mokun.kit.speech.DictationProblem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class DictationSessionTest {
    private val engine = FakeListening()
    private var outcome = PermissionOutcome(granted = true)

    private fun TestScope.session(preferred: List<String> = listOf("de-DE", "en-US")) =
        DictationSession(backgroundScope, engine, { preferred }) { outcome }

    @Test
    fun aTapAsksForThePermissionThenListensInThePreferredLanguage() = runTest {
        val s = session()
        s.toggle()
        runCurrent()
        assertEquals("de-DE", engine.started.single().languageTag)
        engine.emit(1, ListeningEvent.Ready)
        engine.emit(1, ListeningEvent.Partial("guten"))
        assertEquals(DictationPhase.Listening, s.state.value.phase)
        assertEquals("guten", s.state.value.transcript)
    }

    @Test
    fun aRefusedPermissionStartsNothing() = runTest {
        outcome = PermissionOutcome(granted = false, permanentlyDenied = true)
        val s = session()
        s.toggle()
        runCurrent()
        assertTrue(engine.started.isEmpty())
        assertEquals(DictationProblem.PermissionDenied(true), s.state.value.problem)
    }

    @Test
    fun leavingTheQuestionIsNoRefusal() = runTest {
        outcome = PermissionOutcome(granted = false, cancelled = true)
        val s = session()
        s.toggle()
        runCurrent()
        assertEquals(DictationPhase.Idle, s.state.value.phase)
        assertEquals(null, s.state.value.problem)
    }

    @Test
    fun theLanguageFallsBackToAnInstalledPack() = runTest {
        engine.installed = listOf("en-US")
        val s = session()
        s.toggle()
        runCurrent()
        assertEquals("en-US", engine.started.single().languageTag)
    }

    @Test
    fun aMissingPackIsAProblemWithADownloadAndNoCloudRecognizer() = runTest {
        engine.installed = listOf("fr-FR")
        val s = session()
        s.toggle()
        runCurrent()
        assertTrue(engine.started.isEmpty())
        assertEquals(DictationProblem.LanguageMissing("de-DE"), s.state.value.problem)
        assertTrue(s.downloadMissingLanguage())
        assertEquals(listOf("de-DE"), engine.downloads)
    }

    @Test
    fun stoppingGivesTheLastWordsOneAndAHalfSeconds() = runTest {
        val s = session()
        s.toggle()
        runCurrent()
        engine.emit(1, ListeningEvent.Ready)
        engine.emit(1, ListeningEvent.Partial("fast fertig"))
        s.toggle()
        assertEquals(1, engine.stops)
        assertEquals(DictationPhase.Finishing, s.state.value.phase)
        advanceTimeBy(1_400)
        assertEquals(DictationPhase.Finishing, s.state.value.phase)
        advanceTimeBy(200)
        assertEquals(DictationPhase.Idle, s.state.value.phase)
        assertEquals("fast fertig", s.state.value.transcript)
        assertEquals(1, engine.cancels)
    }

    @Test
    fun theNextSessionStartsAfterAnEndOfSpeech() = runTest {
        val s = session()
        s.toggle()
        runCurrent()
        engine.emit(1, ListeningEvent.Ready)
        engine.emit(1, ListeningEvent.Final("eins"))
        engine.emit(1, ListeningEvent.Ended(ListeningEnd.Normal))
        runCurrent()
        assertEquals(2, engine.started.size)
        assertEquals(2, engine.started.last().session)
    }

    @Test
    fun noOnDeviceRecognizerIsReportedNotReplaced() = runTest {
        val s = session()
        s.toggle()
        runCurrent()
        engine.emit(1, ListeningEvent.Ended(ListeningEnd.Unavailable))
        assertEquals(DictationProblem.NoOnDeviceRecognizer, s.state.value.problem)
        assertEquals(DictationPhase.Idle, s.state.value.phase)
    }
}
