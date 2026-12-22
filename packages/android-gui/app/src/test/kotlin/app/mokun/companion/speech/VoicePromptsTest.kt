package app.mokun.companion.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechTerms
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

@OptIn(ExperimentalCoroutinesApi::class)
class VoicePromptsTest {
    private val download = VoicePrompt.Download(SpeechEngine.Supertonic, 150_000_000L)
    private val consent = VoicePrompt.Consent(SpeechTerms(1, false, "Terms", "text"))

    @Test
    fun `a question stays open until it is answered, then it is gone`() = runTest {
        val prompts = VoicePrompts()
        val answer = async { prompts.ask(download) }
        runCurrent()
        assertEquals(download, prompts.current.value)
        prompts.answer(true)
        assertTrue(answer.await())
        assertNull(prompts.current.value)
    }

    @Test
    fun `a new question answers the one before with a no`() = runTest {
        val prompts = VoicePrompts()
        val first = async { prompts.ask(download) }
        runCurrent()
        val second = async { prompts.ask(consent) }
        runCurrent()
        assertFalse(first.await())
        assertEquals(consent, prompts.current.value)
        prompts.answer(true)
        assertTrue(second.await())
    }

    @Test
    fun `a question nobody waits for any more is withdrawn`() = runTest {
        val prompts = VoicePrompts()
        val answer = async { prompts.ask(download) }
        runCurrent()
        answer.cancel()
        runCurrent()
        assertNull(prompts.current.value)
    }
}
