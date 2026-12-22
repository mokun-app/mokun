package app.mokun.speech

import app.mokun.kit.speech.ReadAloudProblem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ReadAloudSessionTest {
    private val voice = FakeVoice()
    private val focus = FakeFocus()
    private val session = ReadAloudSession(voice, focus) { text -> if (text.contains("Guten")) "de" else null }

    @Test
    fun speaksTheSentencesOfAMessageUnderTheFocusAndFreesItAtTheEnd() {
        session.speak("m1", "**Guten** Tag. Wie geht es dir?")
        assertEquals("m1", session.state.value.messageId)
        assertTrue(focus.held)
        val said = voice.said.single()
        assertEquals(listOf("Guten Tag.", "Wie geht es dir?"), said.sentences)
        assertEquals("de", said.tag)
        voice.sink!!.done(said.run, 0)
        assertTrue(focus.held)
        voice.sink!!.done(said.run, 1)
        assertNull(session.state.value.messageId)
        assertFalse(focus.held)
    }

    @Test
    fun aSecondTapStopsAndAnotherMessageSwitches() {
        session.speak("m1", "One. Two.")
        session.speak("m1", "One. Two.")
        assertNull(session.state.value.messageId)
        assertEquals(1, voice.stops)
        session.speak("m1", "One.")
        session.speak("m2", "Other.")
        assertEquals("m2", session.state.value.messageId)
        assertEquals(3, voice.said.size)
    }

    @Test
    fun noOfflineVoiceIsAProblemOfThatMessageNotASilentCloudFallback() {
        session.speak("m1", "One.")
        voice.sink!!.failed(voice.said.single().run, VoiceProblem.NoVoice)
        assertEquals(ReadAloudProblem.NoOfflineVoice, session.state.value.problem)
        assertEquals("m1", session.state.value.problemMessageId)
        val first = session.state.value
        session.speak("m1", "Once more.")
        voice.sink!!.failed(voice.said.last().run, VoiceProblem.NoVoice)
        assertTrue(session.state.value != first)
        assertFalse(focus.held)
    }

    @Test
    fun theVoiceFilesMissingOrTheDiskFullAreTheirOwnProblems() {
        session.speak("m1", "One.")
        voice.sink!!.failed(voice.said.last().run, VoiceProblem.Unavailable)
        assertEquals(ReadAloudProblem.Unavailable, session.state.value.problem)
        session.speak("m1", "One.")
        voice.sink!!.failed(voice.said.last().run, VoiceProblem.NoSpace)
        assertEquals(ReadAloudProblem.NoSpace, session.state.value.problem)
    }

    @Test
    fun declinedDownloadStopsTheReadingWithoutAProblem() {
        session.speak("m1", "One.")
        voice.sink!!.failed(voice.said.last().run, VoiceProblem.Declined)
        assertNull(session.state.value.messageId)
        assertNull(session.state.value.problem)
        assertFalse(focus.held)
    }

    @Test
    fun losingTheFocusOrTheHeadphonesStopsTheReading() {
        session.speak("m1", "One. Two.")
        focus.onLost()
        assertNull(session.state.value.messageId)
        assertFalse(focus.held)
    }

    @Test
    fun aRefusedFocusReadsNothing() {
        focus.grant = false
        session.speak("m1", "One.")
        assertNull(session.state.value.messageId)
        assertEquals(ReadAloudProblem.Failed, session.state.value.problem)
    }

    @Test
    fun leavingAnotherChatLeavesTheReadingAlone() {
        session.speak("m1", "One. Two.")
        session.stop("other")
        assertEquals("m1", session.state.value.messageId)
        session.stop("m1")
        assertNull(session.state.value.messageId)
    }
}
