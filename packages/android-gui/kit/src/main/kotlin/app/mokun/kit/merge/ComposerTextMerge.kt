package app.mokun.kit.merge

import app.mokun.kit.markdown.trimInlineSpaces
import app.mokun.kit.markdown.trimSpacesAndBreaks

/** How the composer text combines with text that arrives while something else owns it. */
public object ComposerTextMerge {
    /** A rejected send's text goes back first, then whatever was typed since. */
    public fun restored(rejected: String, current: String): String {
        val typed = current.trimSpacesAndBreaks()
        val sent = rejected.trimSpacesAndBreaks()
        if (typed.isEmpty()) return rejected
        if (sent.isEmpty() || typed == sent) return current
        return rejected + "\n" + current
    }

    /** Loading a message for editing would throw away a draft the person typed (not an edit already open). */
    public fun editReplacesDraft(composerText: String, editing: Boolean): Boolean =
        !editing && composerText.trimSpacesAndBreaks().isNotEmpty()
}

/**
 * Dictation writes `base + transcript` into the composer. Text typed while it records becomes the new
 * base, so the transcript never overwrites an edit.
 */
public class DictationMerge(private var base: String) {
    /** The composer text this merge wrote last; a different text means the person edited it. */
    private var written: String? = null

    /** The part of the cumulative transcript already folded into [base]. */
    private var consumed = ""
    private var lastTranscript = ""

    public fun apply(transcript: String, currentText: String): String {
        val last = written
        if (last != null && currentText != last) {
            base = currentText
            consumed = lastTranscript
        }
        lastTranscript = transcript
        val spoken = if (transcript.startsWith(consumed)) transcript.substring(consumed.length) else transcript
        val tail = spoken.trimInlineSpaces()
        val merged = if (tail.isEmpty()) base else if (base.isEmpty()) tail else "$base $tail"
        written = merged
        return merged
    }
}

/** The speech recognizer's locale: the person's first preferred language it can recognize. */
public object RecognizerLocale {
    public fun pick(preferred: List<String>, supported: List<String>): String? {
        val normalized = supported.map { it.replace('_', '-') }
        for (tag in preferred) {
            val wanted = tag.replace('_', '-')
            normalized.firstOrNull { it.equals(wanted, ignoreCase = true) }?.let { return it }
            normalized.firstOrNull { languageCode(it) == languageCode(wanted) }?.let { return it }
        }
        return null
    }

    public fun languageCode(tag: String): String =
        tag.split('-', '_').firstOrNull { it.isNotEmpty() }?.lowercase().orEmpty()
}
