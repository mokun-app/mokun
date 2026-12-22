package app.mokun.kit.speech

import java.util.Locale
import kotlinx.serialization.Serializable

/** One entry of the runtime's voice catalog (`speechStatus.voices`). */
@Serializable
public data class SpeechVoice(
    val id: String,
    val engine: String,
    /** The engine's speaker id. */
    val sid: Int,
    val name: String,
    val gender: String = "",
    /** Primary language subtags the voice speaks. */
    val languages: List<String> = emptyList(),
)

@Serializable
public data class SpeechTerms(
    val version: Int,
    val accepted: Boolean,
    val title: String,
    /** Plain text: intro, heading, one `- ` line per restriction, closing. */
    val text: String,
)

@Serializable
public data class SpeechStoredSettings(val voiceId: String? = null, val speed: Double = 1.0)

@Serializable
public data class SpeechEngineStatus(val available: Boolean = false)

/** What the speech plane can do on the computer, with the terms in the app's language (`speechStatus`). */
@Serializable
public data class SpeechStatus(
    val engines: Map<String, SpeechEngineStatus> = emptyMap(),
    val voices: List<SpeechVoice> = emptyList(),
    val terms: SpeechTerms,
    val settings: SpeechStoredSettings = SpeechStoredSettings(),
) {
    /** What the player speaks with. */
    val playback: SpeechPlayback get() = SpeechPlayback(settings.voiceId, settings.speed, voices)
}

/** The voice and pace of the computer's settings, read for every chunk. */
public data class SpeechPlayback(val voiceId: String? = null, val speed: Double = 1.0, val voices: List<SpeechVoice> = emptyList())

/** The engine, speaker and language input a chunk is spoken with (mirrors the runtime's `speech-voices.ts` / `speech-routing.ts`). */
public object SpeechVoiceMap {
    /** Supertonic 3's language inputs; anything else is [LANGUAGE_AGNOSTIC], which has the model infer the language. */
    public val supertonicLanguages: Set<String> = setOf(
        "ar", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi", "fr", "hi", "hr", "hu", "id", "it",
        "ja", "ko", "lt", "lv", "nl", "pl", "pt", "ro", "ru", "sk", "sl", "sv", "tr", "uk", "vi",
    )
    public const val LANGUAGE_AGNOSTIC: String = "na"

    /** The default speakers: Supertonic's first female preset, Kokoro's first Chinese female. */
    public fun defaultSid(engine: SpeechEngine): Int = when (engine) {
        SpeechEngine.Supertonic -> 0
        SpeechEngine.KokoroChinese -> 3
    }

    /** The pace range the runtime stores (`speechSetPreferences`). */
    public val paceRange: ClosedFloatingPointRange<Double> = 0.5..2.0

    public fun primaryLanguage(tag: String?): String? =
        tag?.trim()?.split('-', '_')?.firstOrNull()?.lowercase()?.takeIf { it.isNotEmpty() }

    public fun supertonicLanguage(tag: String?): String = primaryLanguage(tag)?.takeIf { it in supertonicLanguages } ?: LANGUAGE_AGNOSTIC

    /** The chosen voice's speaker id when it belongs to [engine], else the engine's default. */
    public fun sid(engine: SpeechEngine, voiceId: String?, voices: List<SpeechVoice>): Int =
        voices.firstOrNull { it.id == voiceId && it.engine == engine.id }?.sid ?: defaultSid(engine)

    public fun pace(speed: Double): Float = speed.coerceIn(paceRange).toFloat()

    /**
     * Which engine speaks [text], decided by script and never by words: written Chinese goes to Kokoro,
     * everything else to Supertonic with [languageTag] mapped to one of its language inputs.
     */
    public fun route(text: String, languageTag: String?): SpeechRoute {
        val primary = primaryLanguage(languageTag)
        if (primary != "ja" && primary != "ko" && isChineseScript(text)) return SpeechRoute(SpeechEngine.KokoroChinese, "zh")
        return SpeechRoute(SpeechEngine.Supertonic, supertonicLanguage(languageTag))
    }

    /** Letters mostly Han and no kana or Hangul. */
    public fun isChineseScript(text: String): Boolean {
        var han = 0
        var letters = 0
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            i += Character.charCount(cp)
            if (!Character.isLetter(cp)) continue
            when (Character.UnicodeScript.of(cp)) {
                Character.UnicodeScript.HIRAGANA, Character.UnicodeScript.KATAKANA, Character.UnicodeScript.HANGUL -> return false
                Character.UnicodeScript.HAN -> han++
                else -> Unit
            }
            letters++
        }
        return han > 0 && han * 2 > letters
    }
}

public data class SpeechRoute(val engine: SpeechEngine, val lang: String)

/** How the voices read in a picker: the engine's voice code plus the language(s) it speaks. */
public object SpeechVoiceLabel {
    /**
     * A voice that speaks more languages than this reads as multilingual.
     * @provenance design
     */
    private const val MULTILINGUAL_THRESHOLD = 3

    /** The languages of [voice] in [locale]'s names, or [multilingual] for a voice that speaks many. */
    public fun languages(voice: SpeechVoice, locale: Locale, multilingual: String): String {
        if (voice.languages.size > MULTILINGUAL_THRESHOLD) return multilingual
        return voice.languages.joinToString(", ") { code -> Locale.forLanguageTag(code).getDisplayLanguage(locale).ifBlank { code } }
    }

    /** Multilingual voices first, then the single-language ones. */
    public fun ordered(voices: List<SpeechVoice>): List<SpeechVoice> =
        voices.sortedWith(compareByDescending<SpeechVoice> { it.languages.size }.thenBy { it.id })

    /** The speeds the picker offers; the computer clamps to the pace range. The stored speed joins them when it lies between. */
    public fun speeds(current: Double): List<Double> {
        val grid = listOf(0.8, 1.0, 1.2, 1.5)
        return if (grid.any { kotlin.math.abs(it - current) < SAME_SPEED }) grid else (grid + current).sorted()
    }

    /**
     * Two speeds closer than this are the same step.
     * @provenance design
     */
    private const val SAME_SPEED = 0.005
}
