package app.mokun.companion.settings

import android.content.Context
import android.content.Intent
import android.provider.Settings
import app.mokun.speech.OnDeviceRecognizer
import java.util.Locale

/**
 * The languages this phone can dictate in without a network, as the system reports them. A null list is a probe
 * that failed, which is not the same as none installed.
 */
internal data class VoiceFacts(val dictationAvailable: Boolean, val dictation: List<String>?) {
    companion object {
        /** The language names of [tags] in [locale], one per language, sorted. */
        fun names(tags: List<String>, locale: Locale): List<String> =
            tags.map { Locale.forLanguageTag(it).getDisplayLanguage(locale) }.filter { it.isNotBlank() }
                .map { it.replaceFirstChar { c -> c.titlecase(locale) } }.distinct().sortedWith(compareBy(java.text.Collator.getInstance(locale)) { it })

        suspend fun load(context: Context): VoiceFacts {
            val locale = Locale.getDefault()
            val recognizer = OnDeviceRecognizer(context)
            val available = recognizer.isAvailable()
            return try {
                VoiceFacts(available, if (available) recognizer.installedLanguages()?.let { names(it, locale) } else emptyList())
            } finally {
                recognizer.release()
            }
        }

        fun openSystemSettings(context: Context) {
            // The language page leads to speech recognition; no public action opens that page itself.
            val languages = Intent("android.settings.LANGUAGE_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { context.startActivity(languages) }.onFailure {
                runCatching { context.startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            }
        }
    }
}
