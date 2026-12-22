package app.mokun.kit.speech

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ReadAloudMachineTest {
    private val m = ReadAloudMachine()

    @Test
    fun aTapStartsAndASecondTapOnTheSameMessageStops() {
        val start = m.toggle("m1", "One. Two.", "en")
        assertEquals(listOf(ReadAloudEffect.Speak(1, listOf("One.", "Two."), "en")), start)
        assertEquals("m1", m.state.messageId)
        assertEquals(listOf(ReadAloudEffect.StopSpeaking), m.toggle("m1", "One. Two.", "en"))
        assertNull(m.state.messageId)
    }

    @Test
    fun anotherMessageSwitchesWithoutAGap() {
        m.toggle("m1", "One.", "en")
        val effects = m.toggle("m2", "Other.", "en")
        assertEquals(ReadAloudEffect.StopSpeaking, effects.first())
        assertTrue(effects.last() is ReadAloudEffect.Speak)
        assertEquals("m2", m.state.messageId)
    }

    @Test
    fun finishesAfterTheLastSentence() {
        m.toggle("m1", "One. Two.", "en")
        val run = m.currentRun
        m.sentenceDone(run, 0)
        assertEquals(1, m.state.done)
        m.sentenceDone(run, 1)
        assertNull(m.state.messageId)
    }

    @Test
    fun aCallbackOfAStoppedRunIsIgnored() {
        m.toggle("m1", "One. Two.", "en")
        val old = m.currentRun
        m.toggle("m2", "Three. Four.", "en")
        m.sentenceDone(old, 1)
        assertEquals(0, m.state.done)
        assertEquals("m2", m.state.messageId)
    }

    @Test
    fun aFailureIsKeptForTheMessageItHappenedOn() {
        m.toggle("m1", "One.", "en")
        val effects = m.failed(m.currentRun, ReadAloudProblem.NoOfflineVoice)
        assertEquals(listOf(ReadAloudEffect.StopSpeaking), effects)
        assertEquals("m1", m.state.problemMessageId)
        assertEquals(ReadAloudProblem.NoOfflineVoice, m.state.problem)
        m.toggle("m2", "Two.", "en")
        assertNull(m.state.problem)
    }

    @Test
    fun stopOfAnotherChatsMessageChangesNothing() {
        m.toggle("m1", "One.", "en")
        assertEquals(emptyList(), m.stop("m9"))
        assertEquals(listOf(ReadAloudEffect.StopSpeaking), m.stop("m1"))
    }

    @Test
    fun aMessageOfOnlyCodeSpeaksNothing() {
        assertEquals(emptyList(), m.toggle("m1", "```sh\nls\n```", "en"))
        assertNull(m.state.messageId)
    }
}
