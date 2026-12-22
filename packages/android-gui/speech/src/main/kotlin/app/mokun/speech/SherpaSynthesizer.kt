package app.mokun.speech

import app.mokun.kit.speech.SpeechEngine
import app.mokun.kit.speech.SpeechEngineFiles
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsKokoroModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.CancellationException
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext

/**
 * On-device synthesis with sherpa-onnx: one lazily created engine per model, all native work on one thread
 * of its own, configured like the runtime's `sherpa-native.ts`. The callback of the library asks, between
 * its internal steps, whether to go on: that is how a barge-in cuts a synthesis short.
 */
public class SherpaSynthesizer(
    cores: Int = Runtime.getRuntime().availableProcessors(),
) : Synthesizer {
    private val thread = Executors.newSingleThreadExecutor { Thread(it, "mokun-synthesis").apply { priority = Thread.NORM_PRIORITY } }
    private val dispatcher = thread.asCoroutineDispatcher()
    private val threads = threadsFor(cores)

    /** Touched only on the synthesis thread. */
    private val loaded = mutableMapOf<SpeechEngine, OfflineTts>()

    override suspend fun prewarm(engine: SpeechEngine, folder: File) {
        withContext(dispatcher) { engineFor(engine, folder) }
    }

    override suspend fun synthesize(request: SynthesisRequest, folder: File, cancel: CancelFlag): Pcm = withContext(dispatcher) {
        if (cancel.isCancelled) throw CancellationException()
        val tts = engineFor(request.engine, folder)
        val config = GenerationConfig(speed = 1f, sid = request.sid).apply {
            when (request.engine) {
                SpeechEngine.Supertonic -> {
                    numSteps = SUPERTONIC_STEPS
                    extra = mapOf("lang" to request.language)
                }
                SpeechEngine.KokoroChinese -> silenceScale = KOKORO_SILENCE_SCALE
            }
        }
        val audio = tts.generateWithConfigAndCallback(request.text, config) { if (cancel.isCancelled) 0 else 1 }
        if (cancel.isCancelled) throw CancellationException()
        if (audio.samples.isEmpty() || audio.sampleRate <= 0) throw SynthesisFailure("the engine made no sound")
        Pcm(audio.samples, audio.sampleRate)
    }

    override fun unload() {
        thread.execute {
            loaded.values.forEach { it.release() }
            loaded.clear()
        }
    }

    private fun engineFor(engine: SpeechEngine, folder: File): OfflineTts =
        loaded.getOrPut(engine) {
            try {
                OfflineTts(null, configFor(engine, folder))
            } catch (e: RuntimeException) {
                throw SynthesisFailure("the engine could not be loaded: ${e.message}")
            } catch (e: UnsatisfiedLinkError) {
                throw SynthesisFailure("the voice library is not on this phone: ${e.message}")
            }
        }

    private fun configFor(engine: SpeechEngine, folder: File): OfflineTtsConfig {
        fun path(name: String): String = File(folder, name).path
        return when (engine) {
            SpeechEngine.Supertonic -> OfflineTtsConfig(
                model = OfflineTtsModelConfig(
                    supertonic = OfflineTtsSupertonicModelConfig(
                        durationPredictor = path("duration_predictor.int8.onnx"), textEncoder = path("text_encoder.int8.onnx"),
                        vectorEstimator = path("vector_estimator.int8.onnx"), vocoder = path("vocoder.int8.onnx"),
                        ttsJson = path("tts.json"), unicodeIndexer = path("unicode_indexer.bin"), voiceStyle = path("voice.bin"),
                    ),
                    numThreads = threads,
                ),
                maxNumSentences = 1,
            )
            SpeechEngine.KokoroChinese -> {
                val model = SpeechEngineFiles.kokoroModels.firstOrNull { File(folder, it).isFile } ?: SpeechEngineFiles.kokoroModels[0]
                OfflineTtsConfig(
                    model = OfflineTtsModelConfig(
                        kokoro = OfflineTtsKokoroModelConfig(
                            model = path(model), voices = path("voices.bin"), tokens = path("tokens.txt"),
                            lexicon = listOf(path("lexicon-us-en.txt"), path("lexicon-zh.txt")).joinToString(","),
                        ),
                        numThreads = threads,
                    ),
                    ruleFsts = SpeechEngineFiles.kokoroRuleFsts.map(::path).filter { File(it).isFile }.joinToString(","),
                    maxNumSentences = 1,
                )
            }
        }
    }

    public companion object {
        /**
         * Supertonic denoising steps: the speed and quality middle the sherpa tests use.
         * @provenance external
         */
        private const val SUPERTONIC_STEPS = 5

        /**
         * Kokoro's pause between sentences, as in the sherpa Chinese and English example.
         * @provenance external
         */
        private const val KOKORO_SILENCE_SCALE = 0.2f

        /**
         * At most this many threads of the cores, so the rest of the phone keeps its own.
         * @provenance design
         */
        private const val MAX_THREADS = 4

        /** Half the cores, at most [MAX_THREADS]. */
        public fun threadsFor(cores: Int): Int = (cores / 2).coerceIn(1, MAX_THREADS)
    }
}
