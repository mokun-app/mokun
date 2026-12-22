package app.mokun.kit.speech

import java.util.Locale

/** One voice the device offers, as the rules see it. */
public data class VoiceChoice(
    val name: String,
    val languageTag: String,
    /** The voice needs the network: never used. */
    val needsNetwork: Boolean,
    /** Higher is better (the engine's own quality class). */
    val quality: Int,
    /** The voice's data is on the device. */
    val installed: Boolean = true,
)

/** Which language to speak in and which offline voice speaks it. */
public object SpokenLanguage {
    /** Confidence below which the message's language is left to the app's language. */
    public const val MINIMUM_CONFIDENCE: Float = 0.6f

    /** The language the platform's detector is sure enough about, else null. */
    public fun detected(candidates: List<Pair<String, Float>>): String? =
        candidates.filter { it.second >= MINIMUM_CONFIDENCE }.maxByOrNull { it.second }?.first

    /**
     * The offline voice for [wanted] (the detected language), else for [fallback] (the app's). A voice that
     * needs the network or has no data on the device is never taken. Exact locale beats language-only;
     * then the better quality. Null when no offline voice speaks either language.
     */
    public fun pick(voices: List<VoiceChoice>, wanted: String?, fallback: String): VoiceChoice? {
        val usable = voices.filter { !it.needsNetwork && it.installed }
        for (tag in listOfNotNull(wanted, fallback)) {
            val language = Locale.forLanguageTag(tag).language
            val same = usable.filter { Locale.forLanguageTag(it.languageTag).language == language }
            val exact = same.filter { it.languageTag.equals(tag, ignoreCase = true) }
            (exact.ifEmpty { same }).maxByOrNull { it.quality }?.let { return it }
        }
        return null
    }
}
