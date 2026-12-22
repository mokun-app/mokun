package app.mokun.speech

import app.mokun.kit.speech.PendingSentence
import app.mokun.kit.speech.SpeechChunk
import app.mokun.kit.speech.SpeechChunks
import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechInstallFailure
import app.mokun.kit.speech.SpeechPlanFailure
import app.mokun.kit.speech.SpeechVoiceMap
import java.io.File
import java.util.concurrent.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * The voice of the iPhone on the phone: sentences become chunks ([SpeechChunks]), each chunk is made by the
 * on-device engine while the one before it plays, with the speaker and pace of the computer's settings.
 * Calls and sink events are on [scope]'s (main) dispatcher. When the computer has no voice files to give
 * (an older one), a request goes to [fallback], the phone's own text to speech, if there is one.
 */
public class LocalVoice(
    private val scope: CoroutineScope,
    private val host: VoiceHost,
    private val synthesizer: Synthesizer,
    private val player: ChunkPlayer,
    private val fallback: VoiceEngine? = null,
) : VoiceEngine {
    private val queue = mutableListOf<PendingSentence>()
    private val preparedRuns = mutableSetOf<Int>()
    private val fallbackRuns = mutableSetOf<Int>()
    private val spoken = mutableMapOf<Int, Int>()
    private val folders = mutableMapOf<SpeechEngine, File>()
    private var worker: Job? = null
    private var cancel = CancelFlag()
    private var epoch = 0

    override val level: Float? get() = if (fallbackRuns.isEmpty()) player.level else null

    override var sink: VoiceSink? = null
        set(value) {
            field = value
            fallback?.sink = value
        }

    override fun speak(run: Int, firstIndex: Int, sentences: List<String>, languageTag: String?) {
        if (run in fallbackRuns) return fallback?.speak(run, firstIndex, sentences, languageTag) ?: Unit
        sentences.forEachIndexed { i, text -> queue += PendingSentence(run, firstIndex + i, text, languageTag) }
        if (worker == null) {
            val mine = epoch
            worker = scope.launch {
                try {
                    work(mine)
                } finally {
                    if (worker === coroutineContext[Job]) worker = null
                }
            }
        }
    }

    override fun stop() {
        epoch++
        queue.clear()
        preparedRuns.clear()
        fallbackRuns.clear()
        spoken.clear()
        folders.clear()
        cancel.cancel()
        cancel = CancelFlag()
        player.stop()
        worker?.cancel()
        worker = null
        fallback?.stop()
    }

    override fun shutdown() {
        stop()
        player.release()
        fallback?.shutdown()
    }

    private suspend fun work(mine: Int) {
        while (mine == epoch) {
            val head = queue.firstOrNull() ?: return
            if (head.run !in preparedRuns && !begin(head, mine)) continue
            val chunk = SpeechChunks.take(queue, startOfRun = spoken[head.run] == null) ?: return
            if (!synthesizeChunk(chunk, mine)) dropRun(chunk.run)
        }
    }

    /** Readies [head]'s run: terms, settings, and the files of the engine its first sentence needs. False: the run is over. */
    private suspend fun begin(head: PendingSentence, mine: Int): Boolean {
        val refused = host.prepare()
        if (mine != epoch) return false
        if (refused != null) return refuse(head.run, refused)
        val engine = SpeechVoiceMap.route(head.text, head.languageTag).engine
        try {
            folderOf(engine)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            if (mine != epoch) return false
            return if (e is SpeechPlanFailure.EngineNotOnComputer || e is SpeechPlanFailure.IncompleteEngine) handOver(head.run) else refuse(head.run, problemOf(e))
        }
        preparedRuns += head.run
        return true
    }

    /** Gives the rest of [run] to the fallback voice; false when there is none (then the run fails). */
    private fun handOver(run: Int): Boolean {
        val voice = fallback ?: return refuse(run, VoiceProblem.Unavailable)
        val mine = queue.filter { it.run == run }
        queue.removeAll(mine)
        fallbackRuns += run
        if (mine.isNotEmpty()) voice.speak(run, mine.first().index, mine.map { it.text }, mine.first().languageTag)
        return false
    }

    private fun refuse(run: Int, problem: VoiceProblem): Boolean {
        dropRun(run)
        sink?.failed(run, problem)
        return false
    }

    private fun dropRun(run: Int) {
        queue.removeAll { it.run == run }
    }

    /** Makes and queues one chunk; false when it could not be made (the run's failure is reported). */
    private suspend fun synthesizeChunk(chunk: SpeechChunk, mine: Int): Boolean {
        val route = SpeechVoiceMap.route(chunk.text, chunk.languageTag)
        val playback = host.playback()
        val folder = folderFor(route.engine, chunk.run) ?: return false
        while (player.queuedSeconds > LOOK_AHEAD_SECONDS && mine == epoch) delay(LOOK_AHEAD_POLL_MS)
        if (mine != epoch) return true
        val flag = cancel
        val request = SynthesisRequest(route.engine, chunk.text, route.lang, SpeechVoiceMap.sid(route.engine, playback.voiceId, playback.voices))
        val pcm = try {
            synthesizer.synthesize(request, folder, flag)
        } catch (e: CancellationException) {
            if (mine != epoch) return true
            throw e
        } catch (e: Exception) {
            return refuse(chunk.run, VoiceProblem.Failed)
        }
        if (mine != epoch) return true
        spoken[chunk.run] = (spoken[chunk.run] ?: 0) + 1
        player.enqueue(
            pcm, SpeechVoiceMap.pace(playback.speed),
            onStarted = { scope.launch { if (mine == epoch) sink?.started(chunk.run, chunk.startIndex) } },
            onDone = { scope.launch { if (mine == epoch) chunk.completed.forEach { sink?.done(chunk.run, it) } } },
        )
        return true
    }

    private suspend fun folderOf(engine: SpeechEngine): File = folders[engine] ?: host.folderOf(engine).also { folders[engine] = it }

    private suspend fun folderFor(engine: SpeechEngine, run: Int): File? = try {
        folderOf(engine)
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        refuse(run, problemOf(e))
        null
    }

    private fun problemOf(error: Throwable): VoiceProblem = when (error) {
        is SpeechModelDeclined -> VoiceProblem.Declined
        is SpeechInstallFailure.NotEnoughSpace -> VoiceProblem.NoSpace
        else -> VoiceProblem.Unavailable
    }

    private companion object {
        /**
         * How much sound may wait on the player before the next chunk is made: enough that the next one is
         * ready in time, little enough that a long message does not sit in memory as sound.
         * @provenance design
         */
        const val LOOK_AHEAD_SECONDS = 6.0

        /**
         * How often the look-ahead is checked while the player is full.
         * @provenance design
         */
        const val LOOK_AHEAD_POLL_MS = 100L
    }
}
