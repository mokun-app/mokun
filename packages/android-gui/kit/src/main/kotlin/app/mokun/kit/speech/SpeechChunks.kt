package app.mokun.kit.speech

import java.text.BreakIterator
import java.util.Locale

/** One sentence waiting for the voice. [continues]: a further piece of the same sentence follows it. */
public data class PendingSentence(
    val run: Int,
    val index: Int,
    val text: String,
    val languageTag: String?,
    val continues: Boolean = false,
)

/** What one synthesis call speaks; [completed] are the sentences that are over once it has been heard. */
public data class SpeechChunk(val run: Int, val text: String, val languageTag: String?, val startIndex: Int, val completed: List<Int>)

/**
 * Sentences in, chunks out: the first sentence of a run goes alone (the voice starts as soon as it can),
 * later ones are merged up to a comfortable length (each boundary resets the intonation and costs the
 * engine's fixed start), and a sentence longer than the engine takes is split between words.
 */
public object SpeechChunks {
    /**
     * Later chunks collect sentences up to this length: six seconds of speech at the runtime's measured 17
     * characters per second, so the voice has seconds of audio queued while the next chunk is made.
     * @provenance derived 6 s * 17 characters per second
     */
    public const val MERGE_UNTIL: Int = 100

    /**
     * Longest chunk handed to an engine, in Latin-equivalent characters (the runtime's `MAX_CHUNK_LENGTH`).
     * @provenance design
     */
    public const val MAX_LENGTH: Int = 220

    /** Takes the next chunk off the head of [queue]; null when it is empty. [startOfRun]: nothing of this run was spoken yet. */
    public fun take(queue: MutableList<PendingSentence>, startOfRun: Boolean): SpeechChunk? {
        if (queue.isEmpty()) return null
        val head = split(queue.removeFirst()).let { pieces ->
            queue.addAll(0, pieces.drop(1))
            pieces.first()
        }
        var text = head.text
        val completed = if (head.continues) mutableListOf() else mutableListOf(head.index)
        while (!startOfRun && !head.continues && queue.isNotEmpty() && TalkTurnPolicy.latinEquivalentLength(text) < MERGE_UNTIL) {
            val next = queue.first()
            val fits = TalkTurnPolicy.latinEquivalentLength(text) + TalkTurnPolicy.latinEquivalentLength(next.text) < MAX_LENGTH
            if (next.run != head.run || next.languageTag != head.languageTag || next.continues || !fits) break
            queue.removeFirst()
            text = joined(text, next.text)
            completed += next.index
        }
        return SpeechChunk(head.run, text, head.languageTag, head.index, completed)
    }

    /** [sentence] as pieces of at most [MAX_LENGTH], cut between words and of about equal length. */
    internal fun split(sentence: PendingSentence): List<PendingSentence> {
        val total = TalkTurnPolicy.latinEquivalentLength(sentence.text)
        if (total <= MAX_LENGTH) return listOf(sentence)
        val count = (total + MAX_LENGTH - 1) / MAX_LENGTH
        val share = (total + count - 1) / count
        val locale = sentence.languageTag?.let(Locale::forLanguageTag) ?: Locale.getDefault()
        val pieces = mutableListOf<String>()
        var current = StringBuilder()
        for (unit in wordUnits(sentence.text, locale)) {
            val limit = if (pieces.size == count - 1) MAX_LENGTH else share
            if (current.isNotEmpty() && TalkTurnPolicy.latinEquivalentLength(current.toString() + unit) > limit) {
                pieces += current.toString().trim()
                current = StringBuilder()
            }
            current.append(unit)
        }
        if (current.isNotBlank()) pieces += current.toString().trim()
        return pieces.mapIndexed { i, piece -> sentence.copy(text = piece, continues = i < pieces.lastIndex || sentence.continues) }
    }

    private fun wordUnits(text: String, locale: Locale): List<String> {
        val iterator = BreakIterator.getLineInstance(locale).apply { setText(text) }
        val units = mutableListOf<String>()
        var start = iterator.first()
        var end = iterator.next()
        while (end != BreakIterator.DONE) {
            units += text.substring(start, end)
            start = end
            end = iterator.next()
        }
        return units
    }

    private fun joined(head: String, tail: String): String = if (head.lastOrNull()?.let { it.code >= WIDE_FROM } == true) head + tail else "$head $tail"

    /**
     * The first code point of the East Asian blocks, whose sentences need no space between them.
     * @provenance external
     */
    private const val WIDE_FROM = 0x2E80
}
