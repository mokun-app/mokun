package app.mokun.speech

import android.content.Context
import android.media.AudioAttributes
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import app.mokun.kit.speech.SpokenLanguage
import app.mokun.kit.speech.VoiceChoice
import java.util.Locale

/**
 * The system's text to speech, restricted to voices that work without the network and whose data is on
 * the device. A sentence is one utterance, so a stop lands between words and the state follows the
 * sentences. Until the engine has started, requests wait.
 */
public class AndroidVoice(context: Context) : VoiceEngine {
    private val main = Handler(Looper.getMainLooper())
    private var engine: TextToSpeech? = null
    private var ready = false
    private var failedToStart = false
    private val waiting = ArrayDeque<Pair<Int, () -> Unit>>()

    override var sink: VoiceSink? = null

    init {
        engine = TextToSpeech(context.applicationContext) { status ->
            main.post {
                ready = status == TextToSpeech.SUCCESS
                failedToStart = !ready
                if (ready) configure()
                val queued = waiting.toList()
                waiting.clear()
                queued.forEach { (run, action) -> if (ready) action() else sink?.failed(run, VoiceProblem.NoVoice) }
            }
        }
    }

    override fun speak(run: Int, firstIndex: Int, sentences: List<String>, languageTag: String?) {
        whenReady(run) {
            val tts = engine ?: return@whenReady
            if (!choose(tts, languageTag)) return@whenReady sink?.failed(run, VoiceProblem.NoVoice) ?: Unit
            sentences.forEachIndexed { i, text ->
                val id = "$run.${firstIndex + i}"
                if (tts.speak(text, TextToSpeech.QUEUE_ADD, Bundle.EMPTY, id) == TextToSpeech.ERROR) sink?.failed(run, VoiceProblem.Failed)
            }
        }
    }

    override fun stop() {
        waiting.clear()
        engine?.stop()
    }

    override fun shutdown() {
        waiting.clear()
        engine?.shutdown()
        engine = null
    }

    private fun whenReady(run: Int, action: () -> Unit) {
        when {
            ready -> action()
            failedToStart -> sink?.failed(run, VoiceProblem.NoVoice)
            else -> waiting.addLast(run to action)
        }
    }

    private fun configure() {
        val tts = engine ?: return
        tts.setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ASSISTANT)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        tts.setOnUtteranceProgressListener(progress)
    }

    /** Sets the offline voice for [languageTag] (else the device's language); false when there is none. */
    private fun choose(tts: TextToSpeech, languageTag: String?): Boolean {
        val voices = tts.voices?.toList().orEmpty()
        val picked = SpokenLanguage.pick(voices.map(::choiceOf), languageTag, Locale.getDefault().toLanguageTag()) ?: return false
        val voice = voices.firstOrNull { it.name == picked.name } ?: return false
        return tts.setVoice(voice) == TextToSpeech.SUCCESS
    }

    private fun choiceOf(voice: Voice): VoiceChoice = VoiceChoice(
        name = voice.name,
        languageTag = voice.locale.toLanguageTag(),
        needsNetwork = voice.isNetworkConnectionRequired,
        quality = voice.quality,
        installed = voice.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true,
    )

    private val progress = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String) = post(utteranceId) { run, index -> sink?.started(run, index) }

        override fun onDone(utteranceId: String) = post(utteranceId) { run, index -> sink?.done(run, index) }

        @Deprecated("Replaced by the version with an error code")
        override fun onError(utteranceId: String) = post(utteranceId) { run, _ -> sink?.failed(run, VoiceProblem.Failed) }

        override fun onError(utteranceId: String, errorCode: Int) =
            post(utteranceId) { run, _ -> sink?.failed(run, if (errorCode == TextToSpeech.ERROR_NOT_INSTALLED_YET) VoiceProblem.NoVoice else VoiceProblem.Failed) }
    }

    private fun post(utteranceId: String, action: (run: Int, index: Int) -> Unit) {
        val parts = utteranceId.split('.')
        val run = parts.getOrNull(0)?.toIntOrNull() ?: return
        val index = parts.getOrNull(1)?.toIntOrNull() ?: return
        main.post { action(run, index) }
    }
}
