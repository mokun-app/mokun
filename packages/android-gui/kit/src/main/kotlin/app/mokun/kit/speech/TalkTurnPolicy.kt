package app.mokun.kit.speech

/**
 * Pure decisions of talk mode's listening side, the values of the iPhone's `TalkTurnPolicy`: when an
 * utterance is over, whether speech over the answer is a barge-in, and what is noise. Times are in
 * milliseconds.
 */
public object TalkTurnPolicy {
    /** Silence after a final recognizer result before the utterance is handed on. */
    public const val SILENCE_AFTER_FINAL_MS: Long = 700

    /** Without a final result the utterance is handed on after this much stillness. */
    public const val STILLNESS_WITHOUT_FINAL_MS: Long = 1_800

    /** Latin-equivalent length of text that counts as taking the floor over the answer. */
    public const val BARGE_IN_MINIMUM_LENGTH: Int = 8

    /** Text shorter than this is noise, not a turn, unless the answer before it was a question. */
    public const val NOISE_FLOOR_LENGTH: Int = 4

    /** After the answer stops, the room still carries it for this long (speaker decay plus output latency). */
    public const val ECHO_TAIL_MS: Long = 400

    public enum class Verdict { Submit, Drop }

    public fun submitDelayMs(isFinal: Boolean): Long = if (isFinal) SILENCE_AFTER_FINAL_MS else STILLNESS_WITHOUT_FINAL_MS

    /**
     * While the answer is spoken, long text is the person taking the floor. With echo cancellation
     * ([fullDuplex]) a final result of any length above the noise floor is one too; a partial one stays
     * under the longer threshold because it can still be the answer's own tail.
     */
    public fun isBargeIn(text: String, speaking: Boolean, isFinal: Boolean = false, fullDuplex: Boolean = false): Boolean {
        if (!speaking) return false
        if (latinEquivalentLength(text) >= BARGE_IN_MINIMUM_LENGTH) return true
        return isFinal && fullDuplex && !isNoise(text, afterQuestion = false)
    }

    /** No letter or digit at all, or too short to be a turn (unless it answers a question). */
    public fun isNoise(text: String, afterQuestion: Boolean): Boolean {
        val trimmed = text.trim()
        if (trimmed.none { it.isLetterOrDigit() }) return true
        return !afterQuestion && latinEquivalentLength(trimmed) < NOISE_FLOOR_LENGTH
    }

    /** Whether [text] ends in a question mark (Latin, fullwidth or Arabic): the next short reply is an answer. */
    public fun endsWithQuestion(text: String?): Boolean = text?.trim()?.lastOrNull()?.let { it in "?？؟" } == true

    /** What to do with an utterance once it has been still long enough; [bargedIn]: the voice was already stopped for it. */
    public fun verdict(text: String, speaking: Boolean, afterQuestion: Boolean = false, bargedIn: Boolean = false): Verdict {
        val trimmed = text.trim()
        if (isNoise(trimmed, afterQuestion)) return Verdict.Drop
        if (!bargedIn && speaking && latinEquivalentLength(trimmed) < BARGE_IN_MINIMUM_LENGTH) return Verdict.Drop
        return Verdict.Submit
    }

    /** Characters weighed by script: a CJK character carries about three Latin ones. */
    public fun latinEquivalentLength(text: String): Int {
        var total = 0
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            i += Character.charCount(cp)
            if (Character.isWhitespace(cp)) continue
            total += if (isDenseScript(cp)) 3 else 1
        }
        return total
    }

    private fun isDenseScript(cp: Int): Boolean =
        cp in 0x3040..0x30FF || cp in 0x3400..0x4DBF || cp in 0x4E00..0x9FFF || cp in 0xAC00..0xD7AF || cp in 0xF900..0xFAFF
}

/** The recognizer can report words again after they were handed on; a repeat of the last hand-over is not a new turn. */
public object TalkRepeatGuard {
    /** How long after a hand-over the recognizer may still report its audio. */
    public const val WINDOW_MS: Long = 4_000

    public fun isEcho(text: String, last: String, afterMs: Long): Boolean {
        if (afterMs >= WINDOW_MS) return false
        val new = normalized(text)
        val previous = normalized(last)
        if (new.isEmpty()) return false
        return new == previous || previous.endsWith(new) || previous.startsWith(new)
    }

    /** Whether [heard] is the voice's own sentence coming back through the microphone. */
    public fun isOwnVoice(heard: String, spoken: String): Boolean {
        val new = normalized(heard)
        val voice = normalized(spoken)
        return new.length >= 6 && voice.contains(new)
    }

    private fun normalized(text: String): String = buildString {
        for (c in text.lowercase()) if (c.isLetterOrDigit()) append(c)
    }
}

/**
 * Ends an utterance from the microphone level alone: voice for a moment, then quiet. Levels are the
 * normalized 0..1 readings of [AudioLevel]; times are milliseconds on any monotonic clock.
 */
public class UtteranceEndDetector {
    private var noiseFloor: Float? = null
    private var lastTime: Long? = null
    private var speechSeconds = 0.0
    private var quietSeconds = 0.0

    public val isUtteranceOver: Boolean get() = speechSeconds >= MINIMUM_SPEECH_S && quietSeconds >= SILENCE_ENDS_UTTERANCE_S

    public fun ingest(level: Float, atMs: Long) {
        val elapsed = lastTime?.let { ((atMs - it) / 1000.0).coerceIn(0.0, 0.25) } ?: 0.0
        lastTime = atMs
        val previous = noiseFloor ?: minOf(level, NOISE_FLOOR_CAP)
        val floor = minOf(level, previous + NOISE_FLOOR_RISE * elapsed.toFloat(), NOISE_FLOOR_CAP)
        noiseFloor = floor
        if (level > maxOf(floor + VOICE_MARGIN, MINIMUM_VOICE_LEVEL)) {
            speechSeconds += elapsed
            quietSeconds = 0.0
        } else {
            quietSeconds += elapsed
            if (quietSeconds >= STALE_QUIET_S) speechSeconds = 0.0
        }
    }

    /** The utterance was handed on: start over, keep the noise floor. */
    public fun reset() {
        speechSeconds = 0.0
        quietSeconds = 0.0
        lastTime = null
    }

    private companion object {
        const val MINIMUM_SPEECH_S = 0.3
        const val SILENCE_ENDS_UTTERANCE_S = 0.6
        const val STALE_QUIET_S = 3.0
        const val VOICE_MARGIN = 0.12f
        const val MINIMUM_VOICE_LEVEL = 0.15f
        const val NOISE_FLOOR_CAP = 0.35f
        const val NOISE_FLOOR_RISE = 0.02f
    }
}

/** A microphone reading as the 0..1 level the being and the utterance detector read. */
public object AudioLevel {
    private const val FLOOR_DB = -50f
    private const val CEILING_DB = -12f

    /** The root mean square of 16-bit samples, mapped between the decibel floor and ceiling. */
    public fun ofPcm16(samples: ShortArray, count: Int): Float {
        if (count <= 0) return 0f
        var sum = 0.0
        for (i in 0 until count) {
            val v = samples[i] / 32768.0
            sum += v * v
        }
        return normalized(Math.sqrt(sum / count).toFloat())
    }

    /** The same for [count] float samples from [from] on, as far as there are any. */
    public fun ofFloat(samples: FloatArray, from: Int, count: Int): Float {
        val start = from.coerceIn(0, samples.size)
        val end = (start + count).coerceIn(start, samples.size)
        if (end == start) return 0f
        var sum = 0.0
        for (i in start until end) sum += samples[i].toDouble() * samples[i]
        return normalized(Math.sqrt(sum / (end - start)).toFloat())
    }

    public fun normalized(rms: Float): Float {
        if (!rms.isFinite() || rms <= 0f) return 0f
        val decibels = 20f * Math.log10(rms.toDouble()).toFloat()
        return ((decibels - FLOOR_DB) / (CEILING_DB - FLOOR_DB)).coerceIn(0f, 1f)
    }

    /** The recognizer's own reading (-2..10 dB) on the same scale, for devices where the app owns no microphone tap. */
    public fun ofRecognizerDb(db: Float): Float = ((db + 2f) / 12f).coerceIn(0f, 1f)
}
