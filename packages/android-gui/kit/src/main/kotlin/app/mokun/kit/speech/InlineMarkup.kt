package app.mokun.kit.speech

import app.mokun.kit.markdown.CitationMarkers
import app.mokun.kit.markdown.unicodeRegex

/** Inline Markdown reduced to the words a voice says: emphasis, code ticks, link addresses and citation marks go. */
internal object InlineMarkup {
    private val citation = unicodeRegex(CitationMarkers.PATTERN)
    private val spaceRuns = Regex("[ \\t]{2,}")
    private val spaceBeforeStop = Regex("[ \\t]+([.,;:!?])")

    fun plain(text: String): String {
        val out = StringBuilder()
        var i = 0
        while (i < text.length) {
            i = step(text, i, out)
        }
        return out.toString().let { citation.replace(it, "") }.replace(spaceRuns, " ").replace(spaceBeforeStop, "$1").trim()
    }

    /** Appends what [text] says at [i] and returns where to go on. */
    private fun step(text: String, i: Int, out: StringBuilder): Int {
        val c = text[i]
        return when {
            c == '\\' && i + 1 < text.length && !text[i + 1].isLetterOrDigit() -> {
                out.append(text[i + 1])
                i + 2
            }
            c == '!' && text.startsWith("![", i) -> link(text, i + 1, out, keepWords = true) ?: run { out.append(c); i + 1 }
            c == '[' -> link(text, i, out, keepWords = true) ?: run { out.append(c); i + 1 }
            c == '<' -> autolink(text, i) ?: run { out.append(c); i + 1 }
            text.startsWith("http://", i) || text.startsWith("https://", i) -> skipAddress(text, i)
            c == '`' -> i + 1
            c == '*' || c == '~' -> i + 1
            c == '_' -> if (isMarkerUnderscore(text, i)) i + 1 else { out.append(c); i + 1 }
            else -> { out.append(c); i + 1 }
        }
    }

    /** `[words](address)` at [open]: appends the words, returns the index after the address; null when it is no link. */
    private fun link(text: String, open: Int, out: StringBuilder, keepWords: Boolean): Int? {
        val close = closingBracket(text, open) ?: return null
        if (close + 1 >= text.length || text[close + 1] != '(') return null
        val end = closingParen(text, close + 1) ?: return null
        if (keepWords) out.append(plain(text.substring(open + 1, close)))
        return end + 1
    }

    private fun closingBracket(text: String, open: Int): Int? {
        var depth = 0
        for (j in open until text.length) {
            when (text[j]) {
                '[' -> depth++
                ']' -> if (--depth == 0) return j
            }
        }
        return null
    }

    private fun closingParen(text: String, open: Int): Int? {
        var depth = 0
        for (j in open until text.length) {
            when (text[j]) {
                '(' -> depth++
                ')' -> if (--depth == 0) return j
                '\n' -> return null
            }
        }
        return null
    }

    /** `<https://…>` is an address, not words. */
    private fun autolink(text: String, i: Int): Int? {
        val end = text.indexOf('>', i)
        if (end < 0) return null
        val inner = text.substring(i + 1, end)
        return if (inner.startsWith("http://") || inner.startsWith("https://")) end + 1 else null
    }

    private fun skipAddress(text: String, i: Int): Int {
        var j = i
        while (j < text.length && !text[j].isWhitespace()) j++
        return j
    }

    /** An underscore that opens or closes emphasis, not one inside a word (`snake_case`). */
    private fun isMarkerUnderscore(text: String, i: Int): Boolean {
        val before = text.getOrNull(i - 1)
        val after = text.getOrNull(i + 1)
        val insideWord = before?.isLetterOrDigit() == true && after?.isLetterOrDigit() == true
        return !insideWord
    }
}
