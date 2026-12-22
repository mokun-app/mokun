package app.mokun.speech

import android.content.Context
import android.view.textclassifier.TextClassificationManager
import android.view.textclassifier.TextLanguage
import app.mokun.kit.speech.SpokenLanguage

/** The language of a message from the platform's on-device text classifier; null when it is not sure enough. */
public class PlatformLanguageDetector(context: Context) {
    private val classifier = context.applicationContext.getSystemService(TextClassificationManager::class.java)?.textClassifier

    public fun languageOf(text: String): String? {
        val result = classifier?.detectLanguage(TextLanguage.Request.Builder(text.take(SAMPLE_CHARS)).build()) ?: return null
        val candidates = (0 until result.localeHypothesisCount).map { i ->
            val locale = result.getLocale(i)
            locale.toLanguageTag() to result.getConfidenceScore(locale)
        }
        return SpokenLanguage.detected(candidates)
    }

    private companion object {
        /** A few sentences tell the language; the rest of a long answer only costs time. */
        const val SAMPLE_CHARS = 600
    }
}
