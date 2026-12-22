package app.mokun.companion.settings

import android.content.Context
import android.content.Intent
import android.provider.Settings
import android.speech.tts.TextToSpeech
import app.mokun.speech.OnDeviceRecognizer
import java.util.Locale
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The languages this phone can dictate and read in without a network, as the system reports them. A null list
 * is a probe that failed, which is not the same as none installed.
 */
internal data class VoiceFacts(val dictationAvailable: Boolean, val dictation: List<String>?, val reading: List<String>?) {
    companion object {
        /** The language names of [tags] in [locale], one per language, sorted. */
        fun names(tags: List<String>, locale: Locale): List<String> =
            tags.map { Locale.forLanguageTag(it).getDisplayLanguage(locale) }.filter { it.isNotBlank() }
                .map { it.replaceFirstChar { c -> c.titlecase(locale) } }.distinct().sortedWith(compareBy(java.text.Collator.getInstance(locale)) { it })

        suspend fun load(context: Context): VoiceFacts {
            val locale = Locale.getDefault()
            val recognizer = OnDeviceRecognizer(context)
            val available = recognizer.isAvailable()
            val dictation = if (available) recognizer.installedLanguages()?.let { names(it, locale) } else emptyList()
            return VoiceFacts(available, dictation, readingLanguages(context)?.let { names(it, locale) })
        }

        fun openSystemSettings(context: Context) {
            val tts = Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(tts) }.onFailure {
                runCatching { context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }

        /** The language tags of the voices installed on the device; null when the engine does not start. */
        private suspend fun readingLanguages(context: Context): List<String>? = suspendCancellableCoroutine { done ->
            var engine: TextToSpeech? = null
            engine = TextToSpeech(context.applicationContext) { status ->
                val voices = if (status == TextToSpeech.SUCCESS) engine?.voices else null
                val tags = voices?.filter { !it.isNetworkConnectionRequired && TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in it.features }
                    ?.map { it.locale.toLanguageTag() }
                engine?.shutdown()
                if (done.isActive) done.resume(tags)
            }
            done.invokeOnCancellation { engine?.shutdown() }
        }
    }
}
