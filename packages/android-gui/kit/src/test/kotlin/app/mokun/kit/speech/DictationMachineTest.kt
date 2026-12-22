package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class DictationMachineTest {
    private val m = DictationMachine()

    private fun begin(): List<DictationEffect> {
        assertEquals(listOf(DictationEffect.EnsurePermission), m.handle(DictationEvent.Toggle))
        return m.handle(DictationEvent.Permission(granted = true))
    }

    @Test
    fun aTapAsksForThePermissionThenBeginsASession() {
        assertEquals(listOf(DictationEffect.Begin(1)), begin())
        assertEquals(DictationPhase.Starting, m.state.phase)
        m.handle(DictationEvent.Ready(1))
        assertEquals(DictationPhase.Listening, m.state.phase)
    }

    @Test
    fun aRefusedPermissionIsTheProblemAndNothingStarts() {
        m.handle(DictationEvent.Toggle)
        assertEquals(emptyList(), m.handle(DictationEvent.Permission(granted = false, permanentlyDenied = true)))
        assertEquals(DictationProblem.PermissionDenied(permanently = true), m.state.problem)
        assertEquals(DictationPhase.Idle, m.state.phase)
    }

    @Test
    fun partialsFollowLiveAndFinalsAccumulateAcrossSessions() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Partial(1, "hello"))
        assertEquals("hello", m.state.transcript)
        m.handle(DictationEvent.Final(1, "hello world"))
        val next = m.handle(DictationEvent.SessionEnded(1))
        assertEquals(listOf(DictationEffect.Begin(2)), next)
        m.handle(DictationEvent.Partial(2, "and more"))
        assertEquals("hello world and more", m.state.transcript)
    }

    @Test
    fun aLateResultOfAnEarlierSessionIsIgnored() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Final(1, "one"))
        m.handle(DictationEvent.SessionEnded(1))
        m.handle(DictationEvent.Partial(1, "stale"))
        assertEquals("one", m.state.transcript)
    }

    @Test
    fun stoppingKeepsTheWordsAndGivesTheRecognizerItsGrace() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Partial(1, "almost done"))
        assertEquals(listOf(DictationEffect.StopCapture, DictationEffect.ArmGrace(1500)), m.handle(DictationEvent.Toggle))
        assertEquals(DictationPhase.Finishing, m.state.phase)
        m.handle(DictationEvent.Final(1, "almost done here"))
        val ended = m.handle(DictationEvent.SessionEnded(1))
        assertTrue(DictationEffect.DisarmGrace in ended)
        assertEquals(DictationPhase.Idle, m.state.phase)
        assertEquals("almost done here", m.state.transcript)
    }

    @Test
    fun theGraceEndsTheSessionKeepingWhatWasHeard() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Partial(1, "tail words"))
        m.handle(DictationEvent.Toggle)
        m.handle(DictationEvent.GraceElapsed)
        assertEquals(DictationPhase.Idle, m.state.phase)
        assertEquals("tail words", m.state.transcript)
    }

    @Test
    fun cancelDropsWhatTheRecognizerHadNotFinished() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Final(1, "kept"))
        m.handle(DictationEvent.SessionEnded(1))
        m.handle(DictationEvent.Partial(2, "dropped"))
        val effects = m.handle(DictationEvent.Cancel)
        assertTrue(DictationEffect.Cancel in effects)
        assertEquals("kept", m.state.transcript)
        assertEquals(DictationPhase.Idle, m.state.phase)
    }

    @Test
    fun twoSilentSessionsInARowEndIt() {
        begin()
        m.handle(DictationEvent.Ready(1))
        assertEquals(listOf(DictationEffect.Begin(2)), m.handle(DictationEvent.SessionEnded(1, silent = true)))
        val last = m.handle(DictationEvent.SessionEnded(2, silent = true))
        assertTrue(DictationEffect.Cancel in last)
        assertEquals(DictationPhase.Idle, m.state.phase)
    }

    @Test
    fun anInterruptionStopsLikeATap() {
        begin()
        m.handle(DictationEvent.Ready(1))
        assertEquals(listOf(DictationEffect.StopCapture, DictationEffect.ArmGrace(1500)), m.handle(DictationEvent.Interrupted))
    }

    @Test
    fun aProblemEndsItAndIsKept() {
        begin()
        m.handle(DictationEvent.Ready(1))
        m.handle(DictationEvent.Final(1, "one"))
        m.handle(DictationEvent.SessionEnded(1, problem = DictationProblem.LanguageMissing("de-DE")))
        assertEquals(DictationPhase.Idle, m.state.phase)
        assertEquals(DictationProblem.LanguageMissing("de-DE"), m.state.problem)
        assertEquals("one", m.state.transcript)
    }
}
