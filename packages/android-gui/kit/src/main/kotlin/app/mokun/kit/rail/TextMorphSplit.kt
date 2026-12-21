package app.mokun.kit.rail

/**
 * A line of text replaced in place, split for the slide motion: the words equal at both ends stay put,
 * the middle leaves and the new middle arrives. `prefix + leaving + suffix` is the old text and
 * `prefix + entering + suffix` the new one, exactly as written.
 */
public data class TextMorphSplit(
    val prefix: String,
    val leaving: String,
    val entering: String,
    val suffix: String,
) {
    /** Nothing moves: the old and the new text are the same. */
    val isUnchanged: Boolean get() = leaving.isEmpty() && entering.isEmpty()

    public companion object {
        /** `keep` false swaps the whole line (a live line that settles, or the other way round). */
        public fun split(old: String, new: String, keep: Boolean = true): TextMorphSplit {
            if (old == new) return TextMorphSplit(new, "", "", "")
            if (!keep) return TextMorphSplit("", old, new, "")
            val before = tokens(old)
            val after = tokens(new)
            var head = 0
            while (head < before.size && head < after.size && before[head] == after[head]) head++
            var tail = 0
            while (tail < before.size - head && tail < after.size - head &&
                before[before.size - 1 - tail] == after[after.size - 1 - tail]
            ) tail++
            return TextMorphSplit(
                prefix = before.subList(0, head).joinToString(""),
                leaving = before.subList(head, before.size - tail).joinToString(""),
                entering = after.subList(head, after.size - tail).joinToString(""),
                suffix = before.subList(before.size - tail, before.size).joinToString(""),
            )
        }

        /** Runs of whitespace and runs of everything else, in order; joined they give the text back. */
        internal fun tokens(text: String): List<String> {
            val out = mutableListOf<String>()
            val run = StringBuilder()
            var runIsSpace = false
            for (character in text) {
                val isSpace = character.isWhitespace()
                if (run.isNotEmpty() && isSpace != runIsSpace) {
                    out.add(run.toString())
                    run.setLength(0)
                }
                run.append(character)
                runIsSpace = isSpace
            }
            if (run.isNotEmpty()) out.add(run.toString())
            return out
        }
    }
}
