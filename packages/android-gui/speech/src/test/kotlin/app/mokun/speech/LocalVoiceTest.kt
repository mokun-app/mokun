package app.mokun.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechPlanFailure
import app.mokun.kit.speech.SpeechPlayback
import app.mokun.kit.speech.SpeechVoice
import java.io.File
import java.util.concurrent.CancellationException
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest

private class FakeVoiceHost : VoiceHost {
    var refusal: VoiceProblem? = null
    var playback = SpeechPlayback(voiceId = "supertonic:M1", speed = 1.2, voices = listOf(SpeechVoice("supertonic:M1", "supertonic", 5, "M1")))
    var folderError: Exception? = null
    val folders = mutableListOf<SpeechEngine>()

    override suspend fun prepare(): VoiceProblem? = refusal

    override fun playback(): SpeechPlayback = playback

    override suspend fun folderOf(engine: SpeechEngine): File {
        folderError?.let { throw it }
        folders += engine
        return File("/voices/${engine.id}")
    }
}

private class FakeSynthesizer : Synthesizer {
    val requests = mutableListOf<SynthesisRequest>()
    val flags = mutableListOf<CancelFlag>()
    var failWith: Exception? = null

    override suspend fun prewarm(engine: SpeechEngine, folder: File) = Unit

    override suspend fun synthesize(request: SynthesisRequest, folder: File, cancel: CancelFlag): Pcm {
        requests += request
        flags += cancel
        failWith?.let { throw it }
        return Pcm(FloatArray(24_000), 24_000)
    }

    override fun unload() = Unit
}

private class FakePlayer : ChunkPlayer {
    class Queued(val pcm: Pcm, val speed: Float, val started: () -> Unit, val done: () -> Unit)

    val queued = mutableListOf<Queued>()
    var stops = 0
    var released = false
    override var queuedSeconds = 0.0
    override var level = 0f

    override fun enqueue(pcm: Pcm, speed: Float, onStarted: () -> Unit, onDone: () -> Unit) {
        queued += Queued(pcm, speed, onStarted, onDone)
    }

    override fun stop() {
        stops++
        queued.clear()
    }

    override fun release() {
        released = true
    }
}

private class Events : VoiceSink {
    val log = mutableListOf<String>()

    override fun started(run: Int, index: Int) {
        log += "started $run.$index"
    }

    override fun done(run: Int, index: Int) {
        log += "done $run.$index"
    }

    override fun failed(run: Int, problem: VoiceProblem) {
        log += "failed $run $problem"
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class LocalVoiceTest {
    private val host = FakeVoiceHost()
    private val synth = FakeSynthesizer()
    private val player = FakePlayer()
    private val events = Events()

    private fun TestScope.voice(fallback: VoiceEngine? = null) = LocalVoice(this, host, synth, player, fallback).also { it.sink = events }

    @Test
    fun firstSentenceAloneThenMergedAndSpokenWithTheComputersVoiceAndPace() = runTest {
        val voice = voice()
        voice.speak(1, 0, listOf("First one.", "Two.", "Three.", "Four."), "de-DE")
        advanceUntilIdle()
        assertEquals(listOf("First one.", "Two. Three. Four."), synth.requests.map { it.text })
        assertEquals(listOf(5, 5), synth.requests.map { it.sid })
        assertEquals(listOf("de", "de"), synth.requests.map { it.language })
        assertEquals(1.2f, player.queued.first().speed)
        player.queued[0].started()
        player.queued[0].done()
        player.queued[1].started()
        player.queued[1].done()
        advanceUntilIdle()
        assertEquals(listOf("started 1.0", "done 1.0", "started 1.1", "done 1.1", "done 1.2", "done 1.3"), events.log)
    }

    @Test
    fun chineseTextGoesToTheChineseEngine() = runTest {
        val voice = voice()
        voice.speak(1, 0, listOf("今天天气很好。"), "zh-CN")
        advanceUntilIdle()
        assertEquals(SpeechEngine.KokoroChinese, synth.requests.single().engine)
        assertEquals(3, synth.requests.single().sid)
        assertEquals(listOf(SpeechEngine.KokoroChinese), host.folders)
    }

    @Test
    fun stopDropsTheQueueCancelsTheSynthesisAndSilencesTheOutput() = runTest {
        val voice = voice()
        voice.speak(1, 0, listOf("One.", "Two."), "en")
        runCurrent()
        voice.stop()
        advanceUntilIdle()
        assertTrue(player.stops >= 1)
        assertTrue(synth.flags.first().isCancelled)
        // What was queued before the stop is never reported afterwards.
        assertEquals(emptyList(), events.log)
        voice.speak(2, 0, listOf("Again."), "en")
        advanceUntilIdle()
        assertEquals("Again.", synth.requests.last().text)
    }

    @Test
    fun aRefusedPreparationFailsTheRunWithItsReasonAndSpeaksNothing() = runTest {
        host.refusal = VoiceProblem.Declined
        voice().speak(4, 0, listOf("Hello."), "en")
        advanceUntilIdle()
        assertEquals(listOf("failed 4 Declined"), events.log)
        assertEquals(emptyList(), synth.requests)
    }

    @Test
    fun aSynthesisErrorFailsTheRunOnceAndDropsItsRest() = runTest {
        synth.failWith = SynthesisFailure("no sound")
        voice().speak(1, 0, listOf("One.", "Two.", "Three."), "en")
        advanceUntilIdle()
        assertEquals(listOf("failed 1 Failed"), events.log)
        assertEquals(1, synth.requests.size)
    }

    @Test
    fun missingFilesAreReportedByTheirKind() = runTest {
        host.folderError = java.io.IOException("offline")
        voice().speak(1, 0, listOf("One."), "en")
        advanceUntilIdle()
        host.folderError = SpeechModelDeclined()
        voice().speak(2, 0, listOf("Two."), "en")
        advanceUntilIdle()
        host.folderError = app.mokun.kit.speech.SpeechInstallFailure.NotEnoughSpace(100)
        voice().speak(3, 0, listOf("Three."), "en")
        advanceUntilIdle()
        assertEquals(listOf("failed 1 Unavailable", "failed 2 Declined", "failed 3 NoSpace"), events.log)
    }

    @Test
    fun aComputerWithoutVoiceFilesHandsTheRunToTheSystemVoice() = runTest {
        host.folderError = SpeechPlanFailure.EngineNotOnComputer
        val fallback = FakeVoice()
        val voice = voice(fallback)
        voice.speak(7, 3, listOf("One.", "Two."), "en")
        advanceUntilIdle()
        val said = fallback.said.single()
        assertEquals(7, said.run)
        assertEquals(3, said.first)
        assertEquals(listOf("One.", "Two."), said.sentences)
        // Later sentences of the same run follow without asking the computer again.
        voice.speak(7, 5, listOf("Three."), "en")
        assertEquals(2, fallback.said.size)
        assertEquals(emptyList(), synth.requests)
        assertNotNull(fallback.sink)
        voice.stop()
        assertEquals(1, fallback.stops)
    }

    @Test
    fun withoutAFallbackAMissingEngineIsUnavailable() = runTest {
        host.folderError = SpeechPlanFailure.IncompleteEngine
        voice().speak(1, 0, listOf("One."), "en")
        advanceUntilIdle()
        assertEquals(listOf("failed 1 Unavailable"), events.log)
    }

    @Test
    fun synthesisCancelledByAStopIsNotAFailure() = runTest {
        synth.failWith = CancellationException()
        val voice = voice()
        voice.speak(1, 0, listOf("One."), "en")
        runCurrent()
        voice.stop()
        advanceUntilIdle()
        assertEquals(emptyList(), events.log)
    }

    @Test
    fun shutdownReleasesThePlayerAndTheFallback() = runTest {
        val fallback = FakeVoice()
        voice(fallback).shutdown()
        assertTrue(player.released)
        assertEquals(1, fallback.shutdowns)
    }
}
